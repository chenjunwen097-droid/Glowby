import { describe, expect, test } from '@jest/globals';
import {
  COMPOSER_PARAMS,
  classifyVoiceGesture,
  finalizeVoiceGesture,
  formatRecordingSeconds,
  insertAtSelection,
  micPermissionNotice,
  normalizeMeteringLevel,
  panelHeightFor,
  parsePersistedKeyboardHeight,
  shouldAutoStopRecording,
  shouldDispatchKeyboardHide,
  shouldDispatchKeyboardShow,
  shouldPersistKeyboardHeight,
  slotHeightFor,
  voicePreparationReleaseNotice,
  voiceZonePresentation,
  waveformBarHeights,
} from '../src/composer/composerSeam';
import type { ComposerState } from '../src/state/composer';

const state = (mode: ComposerState['mode'], holdSlot: ComposerState['holdSlot'] = null): ComposerState => ({
  mode,
  holdSlot,
  instantSwap: false,
});

describe('COMPOSER_PARAMS (stage-0 conclusions)', () => {
  test('matches validated parameters', () => {
    expect(COMPOSER_PARAMS.imeShowProgressThreshold).toBe(0.99);
    expect(COMPOSER_PARAMS.fallbackPanelHeight).toBe(300);
    expect(COMPOSER_PARAMS.minKeyboardHeight).toBe(180);
    expect(COMPOSER_PARAMS.maxKeyboardHeight).toBe(480);
    expect(COMPOSER_PARAMS.voiceSlideUpThreshold).toBe(56);
    expect(COMPOSER_PARAMS.voiceMinDurationMs).toBe(300);
    expect(COMPOSER_PARAMS.voiceMaxDurationMs).toBe(60_000);
  });
});

describe('slotHeightFor holdSlot invariant', () => {
  test('panel modes occupy full panel height', () => {
    expect(slotHeightFor(state('emoji'), 320, 0)).toBe(320);
    expect(slotHeightFor(state('toolbar'), 320, 120)).toBe(320);
  });

  test('keyboard with holdSlot holds at least panel height across all IME positions', () => {
    for (const ime of [0, 80, 200, 319, 320, 400]) {
      const slot = slotHeightFor(state('keyboard', 'emoji'), 320, ime);
      expect(slot).toBeGreaterThanOrEqual(320);
      expect(slot).toBeGreaterThanOrEqual(ime);
    }
    expect(slotHeightFor(state('keyboard', 'toolbar'), 320, 200)).toBe(320);
    expect(slotHeightFor(state('keyboard', 'toolbar'), 320, 360)).toBe(360);
  });

  test('keyboard tracks live IME height minus safe-area bottom inset (edge-to-edge multi-device)', () => {
    expect(slotHeightFor(state('none'), 320, 0)).toBe(0);
    expect(slotHeightFor(state('voice'), 320, 0)).toBe(0);
    // Edge-to-edge Android / iOS: keyboard does NOT shrink window, so slot tracks IME.
    expect(slotHeightFor(state('keyboard'), 320, 320)).toBe(320);
    // Gesture bar (24dp) already padded by <Screen safeAreaBottom>: zero double gap.
    expect(slotHeightFor(state('keyboard'), 320, 320, 24)).toBe(296);
    // 3-button nav (48dp)
    expect(slotHeightFor(state('keyboard'), 320, 320, 48)).toBe(272);
    // iPhone Face ID (34dp)
    expect(slotHeightFor(state('keyboard'), 320, 336, 34)).toBe(302);
    // Smooth dismissal while mode already switched to none/voice.
    expect(slotHeightFor(state('voice'), 320, 120, 20)).toBe(100);
    // Inset larger than IME clamps to 0.
    expect(slotHeightFor(state('keyboard'), 320, 16, 24)).toBe(0);
  });

  test('NaN readings never produce NaN layout', () => {
    expect(slotHeightFor(state('keyboard', 'emoji'), 320, Number.NaN)).toBe(320);
    expect(slotHeightFor(state('emoji'), Number.NaN, 0)).toBe(COMPOSER_PARAMS.fallbackPanelHeight);
  });
});

describe('keyboard show/hide dispatch gates', () => {
  test('KEYBOARD_SHOW only in keyboard mode with holdSlot at progress >= 0.99', () => {
    expect(shouldDispatchKeyboardShow(state('keyboard', 'emoji'), 0.99)).toBe(true);
    expect(shouldDispatchKeyboardShow(state('keyboard', 'toolbar'), 1)).toBe(true);
    expect(shouldDispatchKeyboardShow(state('keyboard', 'emoji'), 0.98)).toBe(false);
    expect(shouldDispatchKeyboardShow(state('keyboard'), 1)).toBe(false);
    expect(shouldDispatchKeyboardShow(state('emoji'), 1)).toBe(false);
    expect(shouldDispatchKeyboardShow(state('keyboard', 'emoji'), Number.NaN)).toBe(false);
  });

  test('KEYBOARD_HIDE only when keyboard fully dismissed without holdSlot', () => {
    expect(shouldDispatchKeyboardHide(state('keyboard'), 0)).toBe(true);
    expect(shouldDispatchKeyboardHide(state('keyboard'), 0.01)).toBe(true);
    expect(shouldDispatchKeyboardHide(state('keyboard'), 0.5)).toBe(false);
    expect(shouldDispatchKeyboardHide(state('keyboard', 'emoji'), 0)).toBe(false);
    expect(shouldDispatchKeyboardHide(state('none'), 0)).toBe(false);
  });
});

describe('persisted keyboard height parsing/persist gate', () => {
  test('accepts plain decimal heights inside [180, 480]', () => {
    expect(parsePersistedKeyboardHeight('320')).toBe(320);
    expect(parsePersistedKeyboardHeight('180')).toBe(180);
    expect(parsePersistedKeyboardHeight('480')).toBe(480);
    expect(parsePersistedKeyboardHeight(' 312.5 ')).toBe(312.5);
  });

  test('rejects invalid, non-decimal and out-of-range values', () => {
    for (const raw of [null, undefined, '', 'abc', '0x12c', '3.12e2', 'NaN', '179', '481', '-320', '32a']) {
      expect(parsePersistedKeyboardHeight(raw)).toBeNull();
    }
  });

  test('persist only at full progress, in range, and on change', () => {
    expect(shouldPersistKeyboardHeight(320, 1, null)).toBe(true);
    expect(shouldPersistKeyboardHeight(320, 0.99, 300)).toBe(true);
    expect(shouldPersistKeyboardHeight(320, 0.5, null)).toBe(false);
    expect(shouldPersistKeyboardHeight(320, 1, 320)).toBe(false);
    expect(shouldPersistKeyboardHeight(Number.NaN, 1, null)).toBe(false);
    expect(shouldPersistKeyboardHeight(100, 1, null)).toBe(false);
    expect(shouldPersistKeyboardHeight(600, 1, null)).toBe(false);
  });

  test('panelHeightFor falls back when nothing persisted and caps on compact screens', () => {
    expect(panelHeightFor(null)).toBe(300);
    expect(panelHeightFor(336)).toBe(336);
    expect(panelHeightFor(Number.NaN)).toBe(300);
    // Compact 600dp phone: cap panel at 45% (270dp) so chat stream stays visible.
    expect(panelHeightFor(360, 600)).toBe(270);
    // Very tiny split-screen keeps at least minKeyboardHeight (180dp).
    expect(panelHeightFor(300, 320)).toBe(180);
  });
});

describe('classifyVoiceGesture 3-zone (full) and 2-zone (agent)', () => {
  const base = { screenWidth: 400, durationMs: 1200 };

  test('full: release in place sends original voice', () => {
    expect(classifyVoiceGesture({ ...base, variant: 'full', dy: 0, absoluteX: 200 })).toBe('send_voice');
    expect(classifyVoiceGesture({ ...base, variant: 'full', dy: -55, absoluteX: 60 })).toBe('send_voice');
  });

  test('full: slide up on left half cancels, right half transcribes (half-screen boundary)', () => {
    expect(classifyVoiceGesture({ ...base, variant: 'full', dy: -56, absoluteX: 199 })).toBe('cancel');
    expect(classifyVoiceGesture({ ...base, variant: 'full', dy: -120, absoluteX: 200 })).toBe('transcribe');
    expect(classifyVoiceGesture({ ...base, variant: 'full', dy: -120, absoluteX: 399 })).toBe('transcribe');
  });

  test('agent: release transcribes, any slide-up cancels', () => {
    expect(classifyVoiceGesture({ ...base, variant: 'agent', dy: 0, absoluteX: 200 })).toBe('transcribe');
    expect(classifyVoiceGesture({ ...base, variant: 'agent', dy: -56, absoluteX: 40 })).toBe('cancel');
    expect(classifyVoiceGesture({ ...base, variant: 'agent', dy: -200, absoluteX: 390 })).toBe('cancel');
  });

  test('too short press never sends', () => {
    expect(classifyVoiceGesture({ ...base, variant: 'full', dy: 0, absoluteX: 200, durationMs: 299 })).toBe('too_short');
    expect(classifyVoiceGesture({ ...base, variant: 'agent', dy: 0, absoluteX: 200, durationMs: 0 })).toBe('too_short');
    expect(classifyVoiceGesture({ ...base, variant: 'full', dy: 0, absoluteX: 200, durationMs: 300 })).toBe('send_voice');
  });

  test('NaN readings fall back safely', () => {
    expect(classifyVoiceGesture({ ...base, variant: 'full', dy: Number.NaN, absoluteX: 200 })).toBe('send_voice');
    expect(classifyVoiceGesture({ ...base, variant: 'full', dy: -100, absoluteX: Number.NaN })).toBe('cancel');
    expect(classifyVoiceGesture({ ...base, variant: 'full', dy: 0, absoluteX: 200, durationMs: Number.NaN })).toBe('too_short');
  });

  test('interrupted gesture always cancels (second finger / system takeover / background)', () => {
    const input = { ...base, variant: 'full' as const, dy: 0, absoluteX: 200 };
    expect(finalizeVoiceGesture(input, true)).toBe('send_voice');
    expect(finalizeVoiceGesture(input, false)).toBe('cancel');
    expect(finalizeVoiceGesture({ ...input, variant: 'agent' }, false)).toBe('cancel');
  });
});

describe('recording cap and microphone permission', () => {
  test('auto-stops at 60s cap', () => {
    expect(shouldAutoStopRecording(59_999)).toBe(false);
    expect(shouldAutoStopRecording(60_000)).toBe(true);
    expect(shouldAutoStopRecording(75_000)).toBe(true);
    expect(shouldAutoStopRecording(Number.NaN)).toBe(false);
  });

  test('permission denial yields a friendly notice, granted yields none', () => {
    expect(micPermissionNotice({ granted: true, canAskAgain: true })).toBeNull();
    expect(micPermissionNotice({ granted: false, canAskAgain: true })).toContain('麦克风');
    expect(micPermissionNotice({ granted: false, canAskAgain: false })).toContain('设置');
  });
});

describe('panel animation timing (#66)', () => {
  test('panel expands over 250ms and content fades in over 180ms', () => {
    expect(COMPOSER_PARAMS.panelExpandMs).toBe(250);
    expect(COMPOSER_PARAMS.panelContentFadeMs).toBe(180);
  });
});

describe('insertAtSelection (emoji at cursor, #66)', () => {
  test('inserts at a collapsed cursor in the middle, cursor lands after the emoji', () => {
    const result = insertAtSelection('你好世界', '😊', { start: 2, end: 2 });
    expect(result.text).toBe('你好😊世界');
    expect(result.selection).toEqual({ start: 4, end: 4 });
  });

  test('replaces a selected range', () => {
    const result = insertAtSelection('你好世界', '❤️', { start: 1, end: 3 });
    expect(result.text).toBe('你❤️界');
    expect(result.selection.start).toBe(1 + '❤️'.length);
    expect(result.selection.end).toBe(result.selection.start);
  });

  test('unknown selection appends at the end', () => {
    expect(insertAtSelection('你好', '😊', null).text).toBe('你好😊');
    expect(insertAtSelection('', '😊', null)).toEqual({
      text: '😊',
      selection: { start: 2, end: 2 },
    });
  });

  test('out-of-range or reversed selections are clamped, never corrupt text', () => {
    expect(insertAtSelection('你好', '😊', { start: 99, end: 99 }).text).toBe('你好😊');
    // Reversed range normalizes to 1..3 and replaces it.
    expect(insertAtSelection('你好世界', '😊', { start: 3, end: 1 }).text).toBe('你😊界');
    expect(insertAtSelection('你好', '😊', { start: Number.NaN, end: Number.NaN }).text).toBe('你好😊');
  });
});

describe('recording overlay metering / waveform / timer (#66)', () => {
  test('metering dB normalizes to a 0.08..1 level like the old overlay', () => {
    expect(normalizeMeteringLevel(0)).toBe(1);
    expect(normalizeMeteringLevel(-30)).toBe(0.5);
    expect(normalizeMeteringLevel(-60)).toBe(0.08);
    expect(normalizeMeteringLevel(-160)).toBe(0.08);
    expect(normalizeMeteringLevel(undefined)).toBe(0.08);
    expect(normalizeMeteringLevel(Number.NaN)).toBe(0.08);
  });

  test('waveform has 12 bars that grow with the level', () => {
    const quiet = waveformBarHeights(0.08);
    const loud = waveformBarHeights(1);
    expect(quiet).toHaveLength(12);
    expect(loud).toHaveLength(12);
    for (let i = 0; i < 12; i += 1) {
      expect(loud[i]).toBeGreaterThan(quiet[i]);
      expect(quiet[i]).toBeGreaterThanOrEqual(8);
      expect(loud[i]).toBeLessThanOrEqual(36);
    }
    expect(Math.max(...loud)).toBe(36);
  });

  test('elapsed time renders as whole seconds', () => {
    expect(formatRecordingSeconds(0)).toBe('0″');
    expect(formatRecordingSeconds(1400)).toBe('1″');
    expect(formatRecordingSeconds(59_600)).toBe('60″');
    expect(formatRecordingSeconds(Number.NaN)).toBe('0″');
  });
});

describe('voice zone presentation (#66)', () => {
  test('hold bar label follows zone and preparation phase', () => {
    expect(voiceZonePresentation('send_voice', 'full', 'preparing').holdLabel).toBe('准备录音…');
    expect(voiceZonePresentation('cancel', 'full', 'recording').holdLabel).toBe('松开 取消');
    expect(voiceZonePresentation('transcribe', 'full', 'recording').holdLabel).toBe('松开 转文字');
    expect(voiceZonePresentation('send_voice', 'full', 'recording').holdLabel).toBe('松开 结束');
    expect(voiceZonePresentation('transcribe', 'agent', 'recording').holdLabel).toBe('松开 转文字');
    expect(voiceZonePresentation('cancel', 'agent', 'recording').holdLabel).toBe('松开 取消');
    expect(voiceZonePresentation(null, 'full', 'idle').holdLabel).toBe('按住说话');
  });

  test('overlay hint follows zone; preparing asks to keep holding', () => {
    expect(voiceZonePresentation('send_voice', 'full', 'preparing').overlayHint).toBe('继续按住录音');
    expect(voiceZonePresentation('cancel', 'full', 'recording').overlayHint).toBe('松开取消');
    expect(voiceZonePresentation('transcribe', 'full', 'recording').overlayHint).toBe('松开转文字');
    expect(voiceZonePresentation('send_voice', 'full', 'recording').overlayHint).toBe('松手发送原声');
    expect(voiceZonePresentation('transcribe', 'agent', 'recording').overlayHint).toBe('松手转文字');
  });

  test('gradient and accent differ per zone: warm send / red cancel / blue transcribe', () => {
    const send = voiceZonePresentation('send_voice', 'full', 'recording');
    const cancel = voiceZonePresentation('cancel', 'full', 'recording');
    const transcribe = voiceZonePresentation('transcribe', 'full', 'recording');
    expect(send.gradientColors).toHaveLength(3);
    expect(new Set([send.accentColor, cancel.accentColor, transcribe.accentColor]).size).toBe(3);
    expect(cancel.gradientColors[2]).toContain('163,66,85');
    expect(transcribe.gradientColors[2]).toContain('72,96,128');
    expect(send.gradientColors[2]).toContain('148,96,46');
  });

  test('releasing during preparation gives a too-short notice, interruption stays silent', () => {
    expect(voicePreparationReleaseNotice(true)).toContain('太短');
    expect(voicePreparationReleaseNotice(false)).toBeNull();
  });
});
