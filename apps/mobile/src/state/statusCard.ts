import type { EmotionKey } from '../assets/placeholderSpec';
import type { StatusCardDto } from '../contracts/api';

export const STATUS_CARD_TTL_MS = 48 * 60 * 60 * 1000;
export const STATUS_CARD_MAX_NOTE_LENGTH = 120;

export const EMOTION_LABELS: Record<EmotionKey, string> = {
  joy: '开心',
  excited: '兴奋',
  missing: '想念',
  calm: '平静',
  expecting: '期待',
  cozy: '惬意',
  tired: '疲惫',
  sad: '委屈',
  heartbroken: '伤心',
  anxious: '焦虑',
  angry: '生气',
  confused: '迷茫',
};

export interface NoteValidationResult {
  valid: boolean;
  remaining: number;
  error: string | null;
}

export function validateStatusCardNote(note: string): NoteValidationResult {
  const remaining = STATUS_CARD_MAX_NOTE_LENGTH - note.length;
  if (note.trim().length === 0) {
    return {
      valid: false,
      remaining,
      error: '写点此刻的心情吧',
    };
  }
  if (note.length > STATUS_CARD_MAX_NOTE_LENGTH) {
    return {
      valid: false,
      remaining,
      error: `最多输入 ${STATUS_CARD_MAX_NOTE_LENGTH} 字`,
    };
  }
  return {
    valid: true,
    remaining,
    error: null,
  };
}

export function createStatusCard(input: {
  authorId: string;
  emotion: EmotionKey;
  note: string;
  photoUrl: string | null;
  nowMs?: number;
}): StatusCardDto {
  const nowMs = input.nowMs ?? Date.now();
  return {
    id: `sc-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    authorId: input.authorId,
    emotion: input.emotion,
    note: input.note.trim().slice(0, STATUS_CARD_MAX_NOTE_LENGTH),
    photoUrl: input.photoUrl,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + STATUS_CARD_TTL_MS).toISOString(),
  };
}

export function isStatusCardActive(
  card: StatusCardDto | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!card) {
    return false;
  }
  const expiresMs = Date.parse(card.expiresAt);
  if (Number.isNaN(expiresMs)) {
    return false;
  }
  return nowMs < expiresMs;
}

export function getRemainingHoursLabel(
  card: StatusCardDto,
  nowMs: number = Date.now(),
): string {
  const expiresMs = Date.parse(card.expiresAt);
  if (Number.isNaN(expiresMs) || nowMs >= expiresMs) {
    return '已下线';
  }
  const remainingMs = expiresMs - nowMs;
  const hours = Math.floor(remainingMs / (60 * 60 * 1000));
  if (hours < 1) {
    return '即将下线';
  }
  return `剩余 ${hours} 小时`;
}

export type HomeStatusLayout = 'empty' | 'single' | 'pair';

export function getHomeStatusLayout(
  myCard: StatusCardDto | null | undefined,
  partnerCard: StatusCardDto | null | undefined,
  nowMs: number = Date.now(),
): HomeStatusLayout {
  const myActive = isStatusCardActive(myCard, nowMs);
  const partnerActive = isStatusCardActive(partnerCard, nowMs);
  if (myActive && partnerActive) {
    return 'pair';
  }
  if (myActive || partnerActive) {
    return 'single';
  }
  return 'empty';
}
