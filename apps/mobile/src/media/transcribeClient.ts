import { getConfiguredAuthClient } from '../auth/authClient';
import type { ApiRequestOptions } from '../transport/apiClient';

export interface TranscribeDeps {
  readBase64: (uri: string) => Promise<string>;
  request: (options: ApiRequestOptions) => Promise<{ text?: string }>;
}

function formatOf(uri: string): 'm4a' | 'wav' | 'mp3' {
  const ext = uri.split('?')[0].split('.').pop()?.toLowerCase();
  return ext === 'wav' || ext === 'mp3' ? ext : 'm4a';
}

async function defaultReadBase64(uri: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read audio failed'));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.readAsDataURL(blob);
  });
}

/**
 * Transcribe a local (or presigned-URL) voice recording via the backend
 * cloud STT endpoint. Throws when unavailable so callers can keep honest
 * copy instead of showing a fabricated transcript.
 */
export async function transcribeAudioUri(
  uri: string,
  durationSec: number,
  deps?: TranscribeDeps,
): Promise<string> {
  const readBase64 = deps?.readBase64 ?? defaultReadBase64;
  const request =
    deps?.request ??
    ((options: ApiRequestOptions) => {
      const authClient = getConfiguredAuthClient();
      if (!authClient) throw new Error('STT requires sign-in');
      return authClient.apiClient.request<{ text?: string }>(options);
    });
  const audioBase64 = await readBase64(uri);
  const result = await request({
    method: 'POST',
    path: '/api/v1/media/transcribe',
    body: {
      audio_base64: audioBase64,
      format: formatOf(uri),
      duration_sec: Math.max(1, Math.min(60, Math.round(durationSec))),
    },
  });
  const text = result?.text?.trim();
  if (!text) throw new Error('empty transcript');
  return text;
}
