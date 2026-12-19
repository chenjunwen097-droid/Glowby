import { expect, test } from '@jest/globals';
import {
  buildCapsuleMessageBody,
  isPlaceholderTranscript,
} from '../src/state/capsuleSend';
import { transcribeAudioUri } from '../src/media/transcribeClient';
import type { CapsuleDraft } from '../src/state/capsule';

const draft: CapsuleDraft = {
  emotion: null,
  content: '  晚安  ',
  audioUrl: 'file:///voice.m4a',
  audioDurationSec: 12,
  transcript: '晚安，我在想你',
  scheduleMode: 'scheduled',
  scheduledDeliverAt: '2026-12-21T14:00:00.000Z',
};

test('buildCapsuleMessageBody maps draft to backend capsule contract', () => {
  expect(buildCapsuleMessageBody(draft, 'c/u/capsule/abc.m4a')).toEqual({
    message_type: 'capsule',
    content: '晚安',
    audio_object_key: 'c/u/capsule/abc.m4a',
    audio_duration_sec: 12,
    transcript: '晚安，我在想你',
    scheduled_deliver_at: Math.floor(Date.parse(draft.scheduledDeliverAt!) / 1000),
  });
  // Placeholder transcript must never be sent as if it were real STT.
  expect(
    buildCapsuleMessageBody(
      { ...draft, transcript: '（封存转写预览将在拆封后对收件人可见）' },
      'k',
    ).transcript,
  ).toBeUndefined();
  expect(isPlaceholderTranscript('（封存转写预览将在拆封后对收件人可见）')).toBe(true);
  expect(isPlaceholderTranscript('真实转写')).toBe(false);
});

test('transcribeAudioUri posts base64 audio and returns text', async () => {
  const seen: unknown[] = [];
  const text = await transcribeAudioUri('file:///voice.m4a', 8, {
    readBase64: async () => 'QUJD',
    request: async (options) => {
      seen.push(options);
      return { text: '你好' };
    },
  });
  expect(text).toBe('你好');
  expect(seen).toEqual([
    {
      method: 'POST',
      path: '/api/v1/media/transcribe',
      body: { audio_base64: 'QUJD', format: 'm4a', duration_sec: 8 },
    },
  ]);
});
