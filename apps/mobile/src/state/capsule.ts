import type { EmotionKey } from '../assets/placeholderSpec';

export const CAPSULE_MAX_SCHEDULE_MS = 72 * 60 * 60 * 1000;
export const CAPSULE_RING_ARCHIVE_MS = 7 * 24 * 60 * 60 * 1000;
export const CAPSULE_MAX_AUDIO_SECONDS = 60;
const MINUTE_MS = 60 * 1000;

export interface CapsuleRecord {
  id: string;
  senderId: string;
  recipientId: string;
  direction: 'received' | 'sent';
  senderLabel: string;
  emotion: EmotionKey | null;
  content: string | null;
  audioUrl: string | null;
  audioDurationSec: number | null;
  transcript: string | null;
  scheduledDeliverAt: string | null;
  deliveredAt: string | null;
  capsuleOpenedAt: string | null;
  capsuleArchivedAt: string | null;
  createdAt: string;
  isWelcomeDemo?: boolean;
  isLocalSimulated?: boolean;
}

export interface CapsuleDraft {
  emotion: EmotionKey | null;
  content: string;
  audioUrl: string | null;
  audioDurationSec: number | null;
  transcript: string | null;
  scheduleMode: 'immediate' | 'scheduled';
  scheduledDeliverAt: string | null;
}

export interface MaskedCapsuleView {
  id: string;
  direction: 'received' | 'sent';
  senderLabel: string;
  emotion: EmotionKey | null;
  isSealed: boolean;
  isDelivered: boolean;
  hasVoice: boolean;
  audioDurationSec: number | null;
  content: string | null;
  audioUrl: string | null;
  transcript: string | null;
  scheduledDeliverAt: string | null;
  deliveredAt: string | null;
  capsuleOpenedAt: string | null;
  capsuleArchivedAt: string | null;
  isWelcomeDemo: boolean;
  isLocalSimulated: boolean;
}

export interface CapsuleScheduleValidation {
  valid: boolean;
  mode: 'immediate' | 'scheduled';
  error: string | null;
}

export interface PartitionedCapsules {
  receivedActive: CapsuleRecord[];
  receivedRing: CapsuleRecord[];
  sentActive: CapsuleRecord[];
  sentRing: CapsuleRecord[];
}

export function canProceedToPreview(draft: {
  content: string;
  audioUrl: string | null;
}): boolean {
  return draft.content.trim().length > 0 || Boolean(draft.audioUrl);
}

export function floorToMinuteMs(ms: number): number {
  return Math.floor(ms / MINUTE_MS) * MINUTE_MS;
}

export function clampScheduleMs(targetMs: number, nowMs: number = Date.now()): number {
  const minMs = floorToMinuteMs(nowMs);
  const maxMs = minMs + CAPSULE_MAX_SCHEDULE_MS;
  return Math.max(minMs, Math.min(maxMs, floorToMinuteMs(targetMs)));
}

export function validateCapsuleSchedule(
  scheduledDeliverAt: string | null,
  nowMs: number = Date.now(),
): CapsuleScheduleValidation {
  if (scheduledDeliverAt === null) {
    return { valid: true, mode: 'immediate', error: null };
  }
  const targetMs = Date.parse(scheduledDeliverAt);
  if (Number.isNaN(targetMs)) {
    return { valid: false, mode: 'scheduled', error: '请选择有效的寄出时间' };
  }
  const minMs = floorToMinuteMs(nowMs);
  const maxMs = minMs + CAPSULE_MAX_SCHEDULE_MS;
  if (targetMs < minMs) {
    return { valid: false, mode: 'scheduled', error: '寄出时间不能早于当前分钟' };
  }
  if (targetMs > maxMs) {
    return { valid: false, mode: 'scheduled', error: '定时寄出最多支持未来 3 天（72 小时）内' };
  }
  return { valid: true, mode: 'scheduled', error: null };
}

function getShanghaiParts(isoString: string) {
  const date = new Date(isoString);
  const formatter = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const lookup = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return {
    month: lookup('month'),
    day: lookup('day'),
    hour: lookup('hour'),
    minute: lookup('minute'),
  };
}

function formatShanghaiDateTime(isoString: string, fallback: string, suffix = ''): string {
  if (Number.isNaN(Date.parse(isoString))) {
    return fallback;
  }
  const { month, day, hour, minute } = getShanghaiParts(isoString);
  return `${month}月${day}日 ${hour}:${minute}${suffix}`;
}

export function formatCapsuleScheduleLabel(isoString: string): string {
  return formatShanghaiDateTime(isoString, '时间待定', ' 送达');
}

export function formatCapsuleTimestamp(isoString: string): string {
  return formatShanghaiDateTime(isoString, '');
}

export function isCapsuleDelivered(
  capsule: CapsuleRecord,
  nowMs: number = Date.now(),
): boolean {
  if (capsule.scheduledDeliverAt !== null) {
    const scheduledMs = Date.parse(capsule.scheduledDeliverAt);
    if (Number.isNaN(scheduledMs) || nowMs < scheduledMs) {
      return false;
    }
  }
  if (capsule.deliveredAt === null) {
    return false;
  }
  const deliveredMs = Date.parse(capsule.deliveredAt);
  if (Number.isNaN(deliveredMs)) {
    return false;
  }
  return deliveredMs <= nowMs;
}

export function canCancelScheduledCapsule(
  capsule: CapsuleRecord,
  nowMs: number = Date.now(),
): boolean {
  if (capsule.direction !== 'sent') {
    return false;
  }
  if (capsule.deliveredAt !== null) {
    return false;
  }
  if (!capsule.scheduledDeliverAt) {
    return false;
  }
  const targetMs = Date.parse(capsule.scheduledDeliverAt);
  if (Number.isNaN(targetMs)) {
    return false;
  }
  return nowMs < targetMs;
}

export function shouldArchiveToRing(
  capsule: CapsuleRecord,
  nowMs: number = Date.now(),
): boolean {
  if (capsule.capsuleArchivedAt !== null) {
    return true;
  }
  if (capsule.capsuleOpenedAt === null) {
    return false;
  }
  const openedMs = Date.parse(capsule.capsuleOpenedAt);
  if (Number.isNaN(openedMs)) {
    return false;
  }
  return nowMs - openedMs >= CAPSULE_RING_ARCHIVE_MS;
}

/**
 * Strips body, transcript, and audio URL whenever a recipient views an
 * undelivered or unopened capsule (`spec.md` §6.6).
 */
export function maskCapsuleForViewer(
  capsule: CapsuleRecord,
  viewerRole: 'sender' | 'recipient',
  nowMs: number = Date.now(),
): MaskedCapsuleView {
  const delivered = isCapsuleDelivered(capsule, nowMs);
  const opened = capsule.capsuleOpenedAt !== null;
  const shouldStrip = viewerRole === 'recipient' && (!delivered || !opened);
  const hasVoice = capsule.isWelcomeDemo ? false : Boolean(capsule.audioUrl);

  return {
    id: capsule.id,
    direction: capsule.direction,
    senderLabel: capsule.senderLabel,
    emotion: capsule.emotion,
    isSealed: !delivered || !opened,
    isDelivered: delivered,
    hasVoice,
    audioDurationSec: shouldStrip || !hasVoice ? null : capsule.audioDurationSec,
    content: shouldStrip ? null : capsule.content,
    audioUrl: shouldStrip || !hasVoice ? null : capsule.audioUrl,
    transcript: shouldStrip ? null : capsule.transcript,
    scheduledDeliverAt: capsule.scheduledDeliverAt,
    deliveredAt: capsule.deliveredAt,
    capsuleOpenedAt: capsule.capsuleOpenedAt,
    capsuleArchivedAt: capsule.capsuleArchivedAt,
    isWelcomeDemo: Boolean(capsule.isWelcomeDemo),
    isLocalSimulated: Boolean(capsule.isLocalSimulated),
  };
}

export function createWelcomeDemoCapsule(nowMs: number = Date.now()): CapsuleRecord {
  const iso = new Date(nowMs).toISOString();
  return {
    id: 'capsule-welcome-demo',
    senderId: 'timemate-system',
    recipientId: 'current-viewer',
    direction: 'received',
    senderLabel: 'TimeMate 欢迎信',
    emotion: null,
    content:
      '欢迎来到情感胶囊。你可以把当下不好意思立刻开口、或想留给几天后的心意轻轻封存起来，支持纯文字或可选原声，等 TA 亲手拆封才可见内容。',
    audioUrl: null,
    audioDurationSec: null,
    transcript: null,
    scheduledDeliverAt: null,
    deliveredAt: iso,
    capsuleOpenedAt: null,
    capsuleArchivedAt: null,
    createdAt: iso,
    isWelcomeDemo: true,
    isLocalSimulated: false,
  };
}

export function createEmptyCapsuleDraft(): CapsuleDraft {
  return {
    emotion: null,
    content: '',
    audioUrl: null,
    audioDurationSec: null,
    transcript: null,
    scheduleMode: 'immediate',
    scheduledDeliverAt: null,
  };
}

export function createCapsuleFromDraft(
  draft: CapsuleDraft,
  context: {
    senderId: string;
    recipientId: string;
    isLocalSimulated?: boolean;
    nowMs?: number;
  },
): CapsuleRecord {
  const nowMs = context.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const isScheduled =
    draft.scheduleMode === 'scheduled' && draft.scheduledDeliverAt !== null;
  const trimmed = draft.content.trim();

  return {
    id: `cap-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    senderId: context.senderId,
    recipientId: context.recipientId,
    direction: 'sent',
    senderLabel: '我',
    // #69 胶囊去掉心情选择：后端 emotion 字段留空不回收契约，存量 draft 心情丢弃。
    emotion: null,
    content: trimmed.length > 0 ? trimmed : null,
    audioUrl: draft.audioUrl,
    audioDurationSec: draft.audioUrl ? draft.audioDurationSec : null,
    transcript: draft.audioUrl ? draft.transcript : null,
    scheduledDeliverAt: isScheduled ? draft.scheduledDeliverAt : null,
    deliveredAt: isScheduled ? null : nowIso,
    capsuleOpenedAt: null,
    capsuleArchivedAt: null,
    createdAt: nowIso,
    isWelcomeDemo: false,
    isLocalSimulated: Boolean(context.isLocalSimulated),
  };
}

export function partitionCapsules(
  capsules: readonly CapsuleRecord[],
  nowMs: number = Date.now(),
): PartitionedCapsules {
  const result: PartitionedCapsules = {
    receivedActive: [],
    receivedRing: [],
    sentActive: [],
    sentRing: [],
  };

  for (const capsule of capsules) {
    const inRing = shouldArchiveToRing(capsule, nowMs);
    if (capsule.direction === 'received') {
      if (inRing) {
        result.receivedRing.push(capsule);
      } else {
        result.receivedActive.push(capsule);
      }
    } else if (inRing) {
      result.sentRing.push(capsule);
    } else {
      result.sentActive.push(capsule);
    }
  }

  return result;
}

export type CapsuleScheduleField = 'year' | 'month' | 'day' | 'hour' | 'minute';

export interface CapsuleScheduleParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/** 本地时区年月日时分拆解（分钟精度），供自绘选择器展示。 */
export function getCapsuleScheduleParts(ms: number): CapsuleScheduleParts {
  const d = new Date(floorToMinuteMs(ms));
  return {
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    hour: d.getHours(),
    minute: d.getMinutes(),
  };
}

/**
 * 年月日时分单字段步进（#69 自绘选择器，无新增依赖）：
 * 目标落在过去或超过 +72h 时不改值并返回拦截文案，恰好 +72h 可选。
 */
export function stepCapsuleScheduleField(
  currentMs: number,
  field: CapsuleScheduleField,
  delta: 1 | -1,
  nowMs: number = Date.now(),
): { ms: number; error: string | null } {
  const d = new Date(floorToMinuteMs(currentMs));
  if (field === 'year') d.setFullYear(d.getFullYear() + delta);
  else if (field === 'month') d.setMonth(d.getMonth() + delta);
  else if (field === 'day') d.setDate(d.getDate() + delta);
  else if (field === 'hour') d.setHours(d.getHours() + delta);
  else d.setMinutes(d.getMinutes() + delta);
  const targetMs = floorToMinuteMs(d.getTime());
  const check = validateCapsuleSchedule(new Date(targetMs).toISOString(), nowMs);
  if (!check.valid) {
    return { ms: floorToMinuteMs(currentMs), error: check.error };
  }
  return { ms: targetMs, error: null };
}
