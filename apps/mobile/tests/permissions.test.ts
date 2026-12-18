import { expect, test } from '@jest/globals';
import {
  buildLoginRedirect,
  deriveAccessTier,
  evaluateAccess,
  type ProtectedAction,
} from '../src/auth/permissions';

test('deriveAccessTier distinguishes guest, unpaired, and paired users', () => {
  expect(deriveAccessTier({ isAuthenticated: false, isPaired: false })).toBe('guest');
  expect(deriveAccessTier({ isAuthenticated: false, isPaired: true })).toBe('guest');
  expect(deriveAccessTier({ isAuthenticated: true, isPaired: false })).toBe('unpaired');
  expect(deriveAccessTier({ isAuthenticated: true, isPaired: true })).toBe('paired');
});

test('buildLoginRedirect preserves safe internal paths and rejects open redirects', () => {
  expect(buildLoginRedirect()).toBe('/(auth)/login');
  expect(buildLoginRedirect('/emotion/capsule')).toBe('/(auth)/login?next=%2Femotion%2Fcapsule');
  expect(buildLoginRedirect('https://evil.com')).toBe('/(auth)/login');
  expect(buildLoginRedirect('//evil.com')).toBe('/(auth)/login');
  expect(buildLoginRedirect('http://localhost:8081/test')).toBe('/(auth)/login');
});

test('evaluateAccess enforces spec.md §2.2 three-tier permission matrix', () => {
  const guestRedirectActions: ProtectedAction[] = [
    'status_card_photo',
    'capsule_send',
    'capsule_voice_stt',
    'mamai_chat',
    'mamai_preferences',
    'communication_guard',
    'partner_chat',
    'room_darkroom_print',
    'doll_connect',
    'profile_edit',
  ];
  for (const action of guestRedirectActions) {
    const decision = evaluateAccess('guest', action, '/emotion/card');
    expect(decision.outcome).toBe('redirect_login');
    expect(decision.route).toBe('/(auth)/login?next=%2Femotion%2Fcard');
  }

  const guestSandboxActions: ProtectedAction[] = [
    'status_card_text',
    'doll_light_preview',
    'capsule_unseal',
    'common_memories',
    'room_roam',
  ];
  for (const action of guestSandboxActions) {
    expect(evaluateAccess('guest', action).outcome).toBe('sandbox');
  }

  const unpairedPairActions: ProtectedAction[] = [
    'status_card_photo',
    'communication_guard',
    'partner_chat',
    'room_darkroom_print',
  ];
  for (const action of unpairedPairActions) {
    const decision = evaluateAccess('unpaired', action);
    expect(decision.outcome).toBe('redirect_pair');
    expect(decision.route).toBe('/pairing');
  }

  const unpairedAllowActions: ProtectedAction[] = [
    'mamai_chat',
    'mamai_preferences',
    'capsule_voice_stt',
    'profile_edit',
    'pair_manage',
  ];
  for (const action of unpairedAllowActions) {
    expect(evaluateAccess('unpaired', action).outcome).toBe('allow');
  }

  expect(evaluateAccess('unpaired', 'capsule_send').outcome).toBe('sandbox');
  expect(evaluateAccess('unpaired', 'doll_connect').outcome).toBe('sandbox');

  const allActions: ProtectedAction[] = [
    ...guestRedirectActions,
    ...guestSandboxActions,
    'pair_manage',
  ];
  for (const action of allActions) {
    expect(evaluateAccess('paired', action).outcome).toBe('allow');
  }
});
