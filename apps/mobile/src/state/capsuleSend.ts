import type { CapsuleDraft } from './capsule';

/** Legacy placeholder filled before STT existed; never a real transcript. */
export const CAPSULE_TRANSCRIPT_PLACEHOLDER =
  '（封存转写预览将在拆封后对收件人可见）';

export function isPlaceholderTranscript(
  transcript: string | null | undefined,
): boolean {
  return !transcript || transcript.trim() === CAPSULE_TRANSCRIPT_PLACEHOLDER;
}

export interface CapsuleMessageBody {
  message_type: 'capsule';
  content: string;
  audio_object_key?: string;
  audio_duration_sec?: number;
  transcript?: string;
  scheduled_deliver_at?: number;
}

/** Map a draft to the backend POST /api/v1/messages capsule contract. */
export function buildCapsuleMessageBody(
  draft: CapsuleDraft,
  audioObjectKey: string | null,
): CapsuleMessageBody {
  const body: CapsuleMessageBody = {
    message_type: 'capsule',
    content: draft.content.trim(),
  };
  if (audioObjectKey) {
    body.audio_object_key = audioObjectKey;
    if (draft.audioDurationSec) {
      body.audio_duration_sec = Math.max(
        1,
        Math.min(60, Math.round(draft.audioDurationSec)),
      );
    }
    if (!isPlaceholderTranscript(draft.transcript)) {
      body.transcript = draft.transcript!.trim();
    }
  }
  if (draft.scheduleMode === 'scheduled' && draft.scheduledDeliverAt) {
    body.scheduled_deliver_at = Math.floor(
      Date.parse(draft.scheduledDeliverAt) / 1000,
    );
  }
  return body;
}
