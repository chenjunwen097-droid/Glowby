import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@jest/globals';
import {
  CAPSULE_MAX_AUDIO_SECONDS,
  CAPSULE_MAX_SCHEDULE_MS,
  CAPSULE_RING_ARCHIVE_MS,
  canCancelScheduledCapsule,
  canProceedToPreview,
  clampScheduleMs,
  createCapsuleFromDraft,
  createEmptyCapsuleDraft,
  createWelcomeDemoCapsule,
  getCapsuleScheduleParts,
  stepCapsuleScheduleField,
  formatCapsuleScheduleLabel,
  maskCapsuleForViewer,
  partitionCapsules,
  shouldArchiveToRing,
  validateCapsuleSchedule,
} from '../src/state/capsule';

test('canProceedToPreview allows text-only or voice-only without forcing recording', () => {
  expect(canProceedToPreview({ content: '', audioUrl: null })).toBe(false);
  expect(canProceedToPreview({ content: '   ', audioUrl: null })).toBe(false);
  expect(canProceedToPreview({ content: '晚安，我在想你', audioUrl: null })).toBe(true);
  expect(canProceedToPreview({ content: '', audioUrl: 'file:///voice.m4a' })).toBe(true);
  expect(canProceedToPreview({ content: '听我说', audioUrl: 'file:///voice.m4a' })).toBe(true);
  expect(CAPSULE_MAX_AUDIO_SECONDS).toBe(60);
});

test('validateCapsuleSchedule strictly clamps schedule between now (minute) and +72h', () => {
  expect(CAPSULE_MAX_SCHEDULE_MS).toBe(72 * 60 * 60 * 1000);
  // 2026-12-19 10:30:45 Asia/Shanghai
  const nowMs = Date.UTC(2026, 11, 19, 2, 30, 45);
  const nowMinuteMs = Date.UTC(2026, 11, 19, 2, 30, 0);

  expect(validateCapsuleSchedule(null, nowMs)).toEqual({
    valid: true,
    mode: 'immediate',
    error: null,
  });

  // Same minute is allowed
  expect(validateCapsuleSchedule(new Date(nowMinuteMs).toISOString(), nowMs).valid).toBe(true);

  // 1 minute in the past is rejected
  expect(
    validateCapsuleSchedule(new Date(nowMinuteMs - 60 * 1000).toISOString(), nowMs).valid,
  ).toBe(false);

  // Exactly +72h from current minute is allowed
  const exactMaxIso = new Date(nowMinuteMs + CAPSULE_MAX_SCHEDULE_MS).toISOString();
  expect(validateCapsuleSchedule(exactMaxIso, nowMs)).toEqual({
    valid: true,
    mode: 'scheduled',
    error: null,
  });

  // +72h + 1 minute is rejected
  const overMaxIso = new Date(nowMinuteMs + CAPSULE_MAX_SCHEDULE_MS + 60 * 1000).toISOString();
  expect(validateCapsuleSchedule(overMaxIso, nowMs).valid).toBe(false);

  // Invalid date string is rejected
  expect(validateCapsuleSchedule('not-a-date', nowMs).valid).toBe(false);

  // clampScheduleMs clamps out-of-range targets to [nowMinute, nowMinute + 72h]
  expect(clampScheduleMs(nowMinuteMs - 10 * 60 * 1000, nowMs)).toBe(nowMinuteMs);
  expect(clampScheduleMs(nowMinuteMs + CAPSULE_MAX_SCHEDULE_MS + 10 * 60 * 1000, nowMs)).toBe(
    nowMinuteMs + CAPSULE_MAX_SCHEDULE_MS,
  );

  // Label formatted in Asia/Shanghai (UTC 02:30 -> 10:30 CST)
  expect(formatCapsuleScheduleLabel(new Date(nowMinuteMs + 60 * 60 * 1000).toISOString())).toBe(
    '12月19日 11:30 送达',
  );
});

test('undelivered and unsealed capsules strip body, transcript, and audio URL for recipient', () => {
  const nowMs = Date.UTC(2026, 11, 19, 2, 0, 0);
  const futureIso = new Date(nowMs + 2 * 60 * 60 * 1000).toISOString();

  const scheduled = createCapsuleFromDraft(
    {
      emotion: 'missing',
      content: '秘密信件内容',
      audioUrl: 'https://media.example.com/secret.m4a',
      audioDurationSec: 18,
      transcript: '原声转写秘密',
      scheduleMode: 'scheduled',
      scheduledDeliverAt: futureIso,
    },
    { senderId: 'u-1', recipientId: 'u-2', nowMs },
  );

  // Sender can preview their own scheduled capsule and cancel before delivery
  expect(canCancelScheduledCapsule(scheduled, nowMs)).toBe(true);
  const senderView = maskCapsuleForViewer(scheduled, 'sender', nowMs);
  expect(senderView.content).toBe('秘密信件内容');
  expect(senderView.audioUrl).toBe('https://media.example.com/secret.m4a');
  expect(senderView.transcript).toBe('原声转写秘密');

  // Recipient sees strictly masked payload before delivery
  const recipientUndelivered = maskCapsuleForViewer(
    { ...scheduled, direction: 'received' },
    'recipient',
    nowMs,
  );
  expect(recipientUndelivered.isSealed).toBe(true);
  expect(recipientUndelivered.content).toBeNull();
  expect(recipientUndelivered.transcript).toBeNull();
  expect(recipientUndelivered.audioUrl).toBeNull();
  expect(recipientUndelivered.audioDurationSec).toBeNull();
  expect(recipientUndelivered.hasVoice).toBe(true);

  // Even if deliveredAt is anomalously populated before scheduledDeliverAt, content stays masked
  const earlyDelivered = maskCapsuleForViewer(
    {
      ...scheduled,
      direction: 'received',
      deliveredAt: new Date(nowMs).toISOString(),
      capsuleOpenedAt: new Date(nowMs).toISOString(),
    },
    'recipient',
    nowMs,
  );
  expect(earlyDelivered.isDelivered).toBe(false);
  expect(earlyDelivered.isSealed).toBe(true);
  expect(earlyDelivered.content).toBeNull();
  expect(earlyDelivered.audioUrl).toBeNull();

  // At exact scheduled delivery timestamp, cancellation is forbidden
  expect(canCancelScheduledCapsule(scheduled, Date.parse(futureIso))).toBe(false);

  // Once delivered but still unopened, recipient STILL cannot see body/transcript/audio
  const deliveredUnopened = {
    ...scheduled,
    direction: 'received' as const,
    deliveredAt: futureIso,
    capsuleOpenedAt: null,
  };
  expect(canCancelScheduledCapsule({ ...deliveredUnopened, direction: 'sent' }, nowMs + 3 * 3600 * 1000)).toBe(false);
  const recipientSealed = maskCapsuleForViewer(deliveredUnopened, 'recipient', nowMs + 3 * 3600 * 1000);
  expect(recipientSealed.isSealed).toBe(true);
  expect(recipientSealed.content).toBeNull();
  expect(recipientSealed.transcript).toBeNull();
  expect(recipientSealed.audioUrl).toBeNull();

  // Once delivered AND opened, recipient sees full content
  const opened = {
    ...deliveredUnopened,
    capsuleOpenedAt: new Date(nowMs + 3 * 3600 * 1000).toISOString(),
  };
  const recipientOpened = maskCapsuleForViewer(opened, 'recipient', nowMs + 3 * 3600 * 1000);
  expect(recipientOpened.isSealed).toBe(false);
  expect(recipientOpened.content).toBe('秘密信件内容');
  expect(recipientOpened.transcript).toBe('原声转写秘密');
  expect(recipientOpened.audioUrl).toBe('https://media.example.com/secret.m4a');
});

test('welcome demo capsule has no audio and ring archive activates at 7 days or manual archive', () => {
  const nowMs = Date.UTC(2026, 11, 19, 2, 0, 0);
  const welcome = createWelcomeDemoCapsule(nowMs);
  expect(welcome.isWelcomeDemo).toBe(true);
  expect(welcome.audioUrl).toBeNull();
  expect(welcome.capsuleOpenedAt).toBeNull();

  const sealedWelcome = maskCapsuleForViewer(welcome, 'recipient', nowMs);
  expect(sealedWelcome.isSealed).toBe(true);
  expect(sealedWelcome.hasVoice).toBe(false);
  expect(sealedWelcome.content).toBeNull();

  const openedWelcome = { ...welcome, capsuleOpenedAt: new Date(nowMs).toISOString() };
  expect(shouldArchiveToRing(openedWelcome, nowMs + CAPSULE_RING_ARCHIVE_MS - 1)).toBe(false);
  expect(shouldArchiveToRing(openedWelcome, nowMs + CAPSULE_RING_ARCHIVE_MS)).toBe(true);

  const manualArchived = { ...openedWelcome, capsuleArchivedAt: new Date(nowMs + 1000).toISOString() };
  expect(shouldArchiveToRing(manualArchived, nowMs + 1000)).toBe(true);

  const partitioned = partitionCapsules(
    [
      welcome,
      manualArchived,
      createCapsuleFromDraft(
        {
          emotion: 'calm',
          content: '测试已寄出',
          audioUrl: null,
          audioDurationSec: null,
          transcript: null,
          scheduleMode: 'immediate',
          scheduledDeliverAt: null,
        },
        { senderId: 'u-1', recipientId: 'u-2', nowMs },
      ),
    ],
    nowMs + 2000,
  );
  expect(partitioned.receivedActive).toHaveLength(1);
  expect(partitioned.receivedRing).toHaveLength(1);
  expect(partitioned.sentActive).toHaveLength(1);
  expect(partitioned.sentRing).toHaveLength(0);
});

test('#69 胶囊不再带心情：空 draft/欢迎胶囊/落库 emotion 恒为空，存量 draft 心情被丢弃', () => {
  const nowMs = Date.UTC(2026, 11, 19, 2, 0, 0);
  expect(createEmptyCapsuleDraft().emotion).toBeNull();
  expect(createWelcomeDemoCapsule(nowMs).emotion).toBeNull();
  const legacy = createCapsuleFromDraft(
    {
      emotion: 'missing',
      content: '存量演示数据',
      audioUrl: null,
      audioDurationSec: null,
      transcript: null,
      scheduleMode: 'immediate',
      scheduledDeliverAt: null,
    },
    { senderId: 'u-1', recipientId: 'u-2', nowMs },
  );
  expect(legacy.emotion).toBeNull();
});

test('#69 定时年月日时分步进：分钟精度、过去不可选、超 72h 拦截文案', () => {
  // 2026-12-19 10:30 Asia/Shanghai
  const nowMs = Date.UTC(2026, 11, 19, 2, 30, 0);
  expect(getCapsuleScheduleParts(nowMs)).toEqual({
    year: 2026,
    month: 12,
    day: 19,
    hour: 10,
    minute: 30,
  });
  // 各字段步进
  expect(stepCapsuleScheduleField(nowMs, 'minute', 1, nowMs).ms).toBe(nowMs + 60 * 1000);
  expect(stepCapsuleScheduleField(nowMs, 'hour', 1, nowMs).ms).toBe(nowMs + 3600 * 1000);
  expect(stepCapsuleScheduleField(nowMs, 'day', 1, nowMs).ms).toBe(nowMs + 24 * 3600 * 1000);
  // 过去不可选：值不变 + 文案
  const past = stepCapsuleScheduleField(nowMs, 'minute', -1, nowMs);
  expect(past.ms).toBe(nowMs);
  expect(past.error).toContain('不能早于当前');
  // 超 72h 拦截：恰好 +72h 可选，再 +1 分钟被拦且值不变
  const maxMs = nowMs + CAPSULE_MAX_SCHEDULE_MS;
  expect(stepCapsuleScheduleField(maxMs - 60 * 1000, 'minute', 1, nowMs)).toEqual({
    ms: maxMs,
    error: null,
  });
  const over = stepCapsuleScheduleField(maxMs, 'minute', 1, nowMs);
  expect(over.ms).toBe(maxMs);
  expect(over.error).toContain('72 小时');
  // 年/月步进必然超 72h 或落入过去，同样被拦
  expect(stepCapsuleScheduleField(nowMs, 'month', 1, nowMs).error).toContain('72 小时');
  expect(stepCapsuleScheduleField(nowMs, 'year', -1, nowMs).error).toContain('不能早于当前');
});

test('#69 补充 UI 源码守卫：无心情区/偏移按钮/固定 540，列表 68dp 与预览 160dp 胶囊资产', () => {
  const read = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');
  const sheet = read('src/components/CapsuleSealSheet.tsx');
  expect(sheet).not.toContain('心情贴纸');
  expect(sheet).not.toContain('EMOTION_KEYS');
  expect(sheet).not.toContain('QUICK_OFFSETS');
  expect(sheet).not.toContain('+15分');
  expect(sheet).not.toContain('maxHeight: 540');
  expect(sheet).toContain('useWindowDimensions');
  for (const label of ['年', '月', '日', '时', '分']) {
    expect(sheet).toContain(`label: '${label}'`);
  }
  const list = read('app/emotion/capsule.tsx');
  expect(list).not.toContain('EMOTION_ASSETS');
  expect(list).not.toContain('EMOTION_LABELS');
  expect(list).toContain('CapsuleArt');
  expect(list).toContain('size={68}');
  const result = read('app/emotion/capsule-result.tsx');
  expect(result).not.toContain('EMOTION_ASSETS');
  expect(result).not.toContain('waxSeal');
  expect(result).toContain('size={160}');
  expect(result).toContain('轻点试拆封');
  const unseal = read('src/components/CapsuleUnsealSheet.tsx');
  expect(unseal).not.toContain('EMOTION_ASSETS');
  expect(unseal).not.toContain('EMOTION_LABELS');
  const art = read('src/components/CapsuleArt.tsx');
  expect(art).toContain('artifact-capsule-dark.png');
  expect(art).toContain('artifact-capsule-light.png');
});
