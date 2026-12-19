import { describe, expect, test } from '@jest/globals';
import {
  DEMO_PREVIEW_MESSAGES,
  decideMaMaiAction,
  pickIcebreakers,
} from '../src/mamai/mamaiAccess';
import { mamaiSheetStyleContract } from '../src/mamai/mamaiSheet';

describe('MaMai access gating', () => {
  test('guest send and preferences trigger login gate with demo preview', () => {
    for (const action of ['send', 'voice_transcribe', 'open_preferences'] as const) {
      const decision = decideMaMaiAction('guest', action);
      expect(decision.kind).toBe('login_gate');
      if (decision.kind === 'login_gate') {
        expect(decision.route).toContain('/(auth)/login');
        expect(decision.route).toContain(encodeURIComponent('/mamai'));
        expect(decision.showDemoPreview).toBe(true);
      }
    }
    expect(DEMO_PREVIEW_MESSAGES.length).toBeGreaterThan(0);
  });

  test('unpaired and paired users can chat and open preferences', () => {
    for (const tier of ['unpaired', 'paired'] as const) {
      expect(decideMaMaiAction(tier, 'send').kind).toBe('allow');
      expect(decideMaMaiAction(tier, 'voice_transcribe').kind).toBe('allow');
      expect(decideMaMaiAction(tier, 'open_preferences').kind).toBe('allow');
    }
  });

  test('icebreakers always yield 3 prompts and rotate groups', () => {
    const first = pickIcebreakers(0);
    expect(first.prompts).toHaveLength(3);
    const second = pickIcebreakers(first.nextGroupIndex);
    expect(second.prompts).toHaveLength(3);
    expect(second.prompts).not.toEqual(first.prompts);
    // Wraps around instead of running out.
    expect(pickIcebreakers(999).prompts).toHaveLength(3);
  });
});

describe('MaMaiSheet style contract', () => {
  test('sheet is 85%-90% of screen height with opaque background', () => {
    for (const mode of ['dark', 'light'] as const) {
      const contract = mamaiSheetStyleContract(800, mode);
      expect(contract.height).toBeGreaterThanOrEqual(800 * 0.85);
      expect(contract.height).toBeLessThanOrEqual(800 * 0.9);
      // Opaque: no rgba() translucency that would let underlying text ghost through.
      expect(contract.backgroundColor).not.toContain('rgba');
      expect(contract.backgroundColor).not.toBe('transparent');
    }
  });
});
