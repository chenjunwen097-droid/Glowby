import base64
import os
import unittest

from tests import _bootstrap  # noqa: F401

from starlette.testclient import TestClient

from app import stt
from app.accounts import uid
from app.db import db, run
from app.main import app

base = '/api/v1/'
WAV = b'RIFF' + b'\x00' * 40


class SttFlow(unittest.TestCase):
    def setUp(self):
        run('delete from limits')
        db.commit()
        self.client = TestClient(app)
        self.user = self.signup()
        self.calls = []
        self.old_transport = stt.transport
        stt.transport = lambda url, fields, data, filename, headers: (
            self.calls.append((url, fields, data, filename, headers))
            or (200, {'text': '晚安，我在想你'})
        )
        os.environ['ZHIPU_API_KEY'] = 'test-zhipu-key'

    def tearDown(self):
        stt.transport = self.old_transport
        os.environ.pop('ZHIPU_API_KEY', None)

    def post(self, path, user='', data=None, status=200):
        r = self.client.post(base + path, json=data or {},
                             headers={'Authorization': 'Bearer ' + user,
                                      'Idempotency-Key': uid()})
        self.assertEqual(r.status_code, status, r.text)
        return r.json()

    def signup(self):
        email = uid() + '@demo.com'
        code = self.post('auth/register', data=dict(email=email, password='password123'))['dev_code']
        return self.post('auth/verify', data=dict(email=email, code=code))['access_token']

    def payload(self, **kw):
        d = dict(audio_base64=base64.b64encode(WAV).decode(),
                 format='wav', duration_sec=5)
        d.update(kw)
        return d

    def test_transcribe_wav_ok_unpaired_allowed(self):
        out = self.post('media/transcribe', self.user, self.payload())
        self.assertEqual(out['text'], '晚安，我在想你')
        url, fields, data, filename, headers = self.calls[0]
        self.assertIn('open.bigmodel.cn', url)
        self.assertEqual(fields['model'], 'glm-asr-2512')
        self.assertEqual(data, WAV)
        self.assertTrue(filename.endswith('.wav'))
        self.assertEqual(headers['Authorization'], 'Bearer test-zhipu-key')

    def test_missing_key_degrades_503(self):
        os.environ.pop('ZHIPU_API_KEY', None)
        self.post('media/transcribe', self.user, self.payload(), status=503)
        self.assertEqual(self.calls, [])

    def test_rejects_bad_format_and_long_duration(self):
        self.post('media/transcribe', self.user,
                  self.payload(format='exe'), status=422)
        self.post('media/transcribe', self.user,
                  self.payload(duration_sec=61), status=422)
        self.post('media/transcribe', self.user,
                  self.payload(audio_base64='!!!not-base64!!!'), status=422)
        self.assertEqual(self.calls, [])

    def test_provider_failure_is_503_not_fabricated(self):
        stt.transport = lambda *a: (500, {'error': 'boom'})
        self.post('media/transcribe', self.user, self.payload(), status=503)
