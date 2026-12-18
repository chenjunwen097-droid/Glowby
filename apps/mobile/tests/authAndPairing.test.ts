import { expect, test } from '@jest/globals';
import {
  isValidEmail,
  isValidInviteCode,
  isValidNickname,
  isValidPassword,
  sanitizeNextPath,
  shouldShowGuestDisclaimer,
} from '../src/auth/authValidation';
import {
  COOLDOWN_DAYS,
  canBindNewPartner,
  cancelUnbind,
  getCooldownRemainingDays,
  initiateUnbind,
  releaseCooldownEarly,
} from '../src/state/pairing';

test('auth validation helpers enforce spec rules', () => {
  expect(isValidEmail('alice@example.com')).toBe(true);
  expect(isValidEmail('bad-email')).toBe(false);

  expect(isValidPassword('12345678')).toBe(true);
  expect(isValidPassword('1234567')).toBe(false);

  expect(isValidNickname('小满')).toBe(true);
  expect(isValidNickname('   ')).toBe(false);
  expect(isValidNickname('a'.repeat(25))).toBe(false);

  expect(isValidInviteCode('123456')).toBe(true);
  expect(isValidInviteCode('12345')).toBe(false);
  expect(isValidInviteCode('12345a')).toBe(false);
});

test('sanitizeNextPath rejects external URLs and handles string arrays', () => {
  expect(sanitizeNextPath('/emotion/capsule')).toBe('/emotion/capsule');
  expect(sanitizeNextPath(['/pairing'])).toBe('/pairing');
  expect(sanitizeNextPath('https://evil.com')).toBeNull();
  expect(sanitizeNextPath('//evil.com')).toBeNull();
  expect(sanitizeNextPath('relative')).toBeNull();
  expect(sanitizeNextPath(undefined)).toBeNull();
});

test('shouldShowGuestDisclaimer is true ONLY for guest tier', () => {
  expect(shouldShowGuestDisclaimer('guest')).toBe(true);
  expect(shouldShowGuestDisclaimer('unpaired')).toBe(false);
  expect(shouldShowGuestDisclaimer('paired')).toBe(false);
});

test('30-day unbind cooldown state machine handles initiate, mutual cancel, and early release', () => {
  expect(COOLDOWN_DAYS).toBe(30);
  const nowMs = Date.UTC(2026, 11, 19, 0, 0, 0);

  const cooling = initiateUnbind('u-1', nowMs);
  expect(cooling.status).toBe('cooling_down');
  expect(cooling.initiatedByUserId).toBe('u-1');
  expect(getCooldownRemainingDays(cooling, nowMs)).toBe(30);

  const almostDoneMs = nowMs + 29 * 24 * 60 * 60 * 1000 + 12 * 60 * 60 * 1000;
  expect(getCooldownRemainingDays(cooling, almostDoneMs)).toBe(1);

  const expiredMs = nowMs + 31 * 24 * 60 * 60 * 1000;
  expect(getCooldownRemainingDays(cooling, expiredMs)).toBe(0);

  const partialCancel = cancelUnbind(cooling, { myConsent: true, partnerConsent: false });
  expect(partialCancel.status).toBe('cooling_down');

  const mutualCancel = cancelUnbind(cooling, { myConsent: true, partnerConsent: true });
  expect(mutualCancel.status).toBe('active');
  expect(mutualCancel.unlinkedAt).toBeNull();

  const unconfirmedRelease = releaseCooldownEarly(cooling, false);
  expect(unconfirmedRelease.status).toBe('cooling_down');

  const confirmedRelease = releaseCooldownEarly(cooling, true);
  expect(confirmedRelease.status).toBe('released');

  expect(canBindNewPartner(null)).toEqual({ allowed: true, requiresEarlyRelease: false });
  expect(canBindNewPartner(confirmedRelease)).toEqual({
    allowed: true,
    requiresEarlyRelease: false,
  });
  expect(canBindNewPartner(cooling)).toEqual({
    allowed: false,
    requiresEarlyRelease: true,
  });
  expect(canBindNewPartner(mutualCancel)).toEqual({
    allowed: false,
    requiresEarlyRelease: false,
  });
});
