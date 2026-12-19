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

export interface EmotionVisualTint {
  lightBg: string;
  darkBg: string;
  accent: string;
}

/** Soft pastel halo tints used behind emotion icons inside the Polaroid card & 6x2 grid. */
export const EMOTION_TINTS: Record<EmotionKey, EmotionVisualTint> = {
  joy: { lightBg: '#FDF0D5', darkBg: 'rgba(255,200,112,0.18)', accent: '#E4A84E' },
  excited: { lightBg: '#FDE9D2', darkBg: 'rgba(255,168,96,0.18)', accent: '#E38E49' },
  missing: { lightBg: '#F7E7E2', darkBg: 'rgba(255,154,176,0.18)', accent: '#DF9B84' },
  calm: { lightBg: '#E3ECE5', darkBg: 'rgba(124,159,214,0.18)', accent: '#7CA895' },
  expecting: { lightBg: '#FCF0D8', darkBg: 'rgba(243,211,156,0.18)', accent: '#DEB05E' },
  cozy: { lightBg: '#F2E7D8', darkBg: 'rgba(223,164,92,0.18)', accent: '#C8A074' },
  tired: { lightBg: '#E8E3DC', darkBg: 'rgba(158,146,138,0.20)', accent: '#9A8B7E' },
  sad: { lightBg: '#E2E8EE', darkBg: 'rgba(118,144,178,0.20)', accent: '#7D92A8' },
  heartbroken: { lightBg: '#DCE5EE', darkBg: 'rgba(184,104,118,0.18)', accent: '#6C849E' },
  anxious: { lightBg: '#F5E4D6', darkBg: 'rgba(214,162,118,0.18)', accent: '#C98A5B' },
  angry: { lightBg: '#F7E1DD', darkBg: 'rgba(216,108,92,0.18)', accent: '#D07462' },
  confused: { lightBg: '#E4E5EC', darkBg: 'rgba(176,156,198,0.18)', accent: '#8388A0' },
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
