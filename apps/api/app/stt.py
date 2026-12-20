"""Cloud speech-to-text via Zhipu GLM-ASR-2512 (existing ZHIPU_API_KEY).

Official limits: wav/mp3 only, <=25MB, <=30s per request; pricing about
0.0002 CNY/second of audio. Mobile recordings are m4a and may run 60s, so
non-wav/mp3 or >30s audio is transcoded/split with ffmpeg when available;
without ffmpeg (or without the key) the endpoint degrades to 503 and the
client keeps its honest "not available" copy instead of fabricating text.
"""

import base64
import binascii
import json
import os
import shutil
import subprocess
import tempfile
import time
import urllib.request
import uuid

from .accounts import HTTPException, check, limit

ENDPOINT = 'https://open.bigmodel.cn/api/paas/v4/audio/transcriptions'
MODEL = 'glm-asr-2512'
MAX_BYTES = 4 * 1024 * 1024
MAX_DURATION_SEC = 60
CHUNK_SEC = 28
# 60s of audio at 28s/chunk is at most 3 chunks; more means the actual
# audio is far longer than the self-reported duration_sec.
MAX_CHUNKS = 3
# Overall budget for ffmpeg + all provider calls in one request.
TOTAL_TIMEOUT_SEC = 90
FFMPEG_TIMEOUT_SEC = 30
PROVIDER_TIMEOUT_SEC = 60


def transport(url, fields, data, filename, headers, timeout=PROVIDER_TIMEOUT_SEC):
    """Multipart POST; returns (status, parsed_json). Patchable in tests."""
    boundary = '----timemate' + uuid.uuid4().hex
    parts = []
    for name, value in fields.items():
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"'
            f'\r\n\r\n{value}\r\n'.encode())
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; '
        f'filename="{filename}"\r\nContent-Type: application/octet-stream'
        f'\r\n\r\n'.encode() + data + b'\r\n')
    parts.append(f'--{boundary}--\r\n'.encode())
    req = urllib.request.Request(
        url, data=b''.join(parts), method='POST',
        headers={**headers,
                 'Content-Type': f'multipart/form-data; boundary={boundary}'})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read() or b'{}')
    except urllib.error.HTTPError as exc:
        return exc.code, {}
    except (OSError, ValueError):
        # Network failure or a non-JSON provider body: both are a provider
        # outage (503 upstream), not a malformed client request.
        return 0, {}


def _chunks(data, fmt, duration, deadline=None):
    """Yield (bytes, filename) pieces the provider accepts (wav/mp3 <=30s)."""
    if fmt in ('wav', 'mp3') and duration <= 30:
        yield data, f'audio.{fmt}'
        return
    ffmpeg = shutil.which('ffmpeg')
    check(ffmpeg, 503, 'Speech-to-text unavailable')
    timeout = FFMPEG_TIMEOUT_SEC
    if deadline is not None:
        timeout = min(timeout, deadline - time.monotonic())
        check(timeout > 0, 503, 'Speech-to-text unavailable')
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, f'in.{fmt}')
        with open(src, 'wb') as fh:
            fh.write(data)
        pattern = os.path.join(tmp, 'part_%03d.mp3')
        try:
            proc = subprocess.run(
                [ffmpeg, '-v', 'error', '-i', src, '-vn', '-ac', '1',
                 '-ar', '16000', '-b:a', '64k', '-f', 'segment',
                 '-segment_time', str(CHUNK_SEC), pattern],
                capture_output=True, timeout=timeout)
        except subprocess.TimeoutExpired:
            raise HTTPException(503, 'Speech-to-text unavailable') from None
        check(proc.returncode == 0, 422, 'Unreadable audio')
        names = sorted(n for n in os.listdir(tmp) if n.startswith('part_'))
        check(names, 422, 'Unreadable audio')
        for name in names:
            with open(os.path.join(tmp, name), 'rb') as fh:
                yield fh.read(), name


def transcribe(u, d):
    """Validate inside the write transaction; transcribe outside it.

    Returns a callable (same pattern as guard.assistant): main.transaction
    commits and releases the global write lock before invoking it, so the
    slow ffmpeg/provider work never blocks other writers. The rate-limit
    row is therefore committed before the provider call and counts the
    attempt even when the provider then fails.
    """
    limit('stt:' + u, 60)  # 60 requests/hour/user
    fmt = d.get('format')
    check(fmt in ('m4a', 'wav', 'mp3'), 422)
    duration = d.get('duration_sec')
    check(type(duration) in (int, float) and 0 < duration <= MAX_DURATION_SEC, 422)
    encoded = d.get('audio_base64')
    check(isinstance(encoded, str) and encoded, 422)
    try:
        data = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, 'Invalid audio encoding') from None
    check(0 < len(data) <= MAX_BYTES, 413, 'Audio too large')
    key = os.getenv('ZHIPU_API_KEY', '').strip()
    check(key, 503, 'Speech-to-text unavailable')

    def run_transcription():
        deadline = time.monotonic() + TOTAL_TIMEOUT_SEC
        chunks = list(_chunks(data, fmt, duration, deadline))
        check(len(chunks) <= MAX_CHUNKS, 422, 'Audio too long')
        texts = []
        for chunk, filename in chunks:
            remaining = deadline - time.monotonic()
            check(remaining > 0, 503, 'Speech-to-text unavailable')
            status, payload = transport(
                ENDPOINT, {'model': MODEL, 'stream': 'false'}, chunk, filename,
                {'Authorization': 'Bearer ' + key},
                timeout=min(PROVIDER_TIMEOUT_SEC, remaining))
            text = payload.get('text') if isinstance(payload, dict) else None
            check(status == 200 and isinstance(text, str), 503,
                  'Speech-to-text unavailable')
            if text.strip():
                texts.append(text.strip())
        return dict(text=''.join(texts))

    return run_transcription
