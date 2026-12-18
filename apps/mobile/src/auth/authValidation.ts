import type { AccessTier } from './permissions';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVITE_CODE_RE = /^\d{6}$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim());
}

export function isValidPassword(password: string): boolean {
  return password.length >= 8;
}

export function isValidNickname(nickname: string): boolean {
  const trimmed = nickname.trim();
  return trimmed.length >= 1 && trimmed.length <= 24;
}

export function isValidInviteCode(code: string): boolean {
  return INVITE_CODE_RE.test(code.trim());
}

export const isValidVerificationCode = isValidInviteCode;

export function sanitizeNextPath(raw: string | string[] | undefined | null): string | null {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (!candidate || !candidate.startsWith('/') || candidate.startsWith('//')) {
    return null;
  }
  return candidate;
}

/**
 * Guest disclaimer (`spec.md` §2.3.5) MUST only appear in guest mode,
 * never when signed in.
 */
export function shouldShowGuestDisclaimer(tier: AccessTier): boolean {
  return tier === 'guest';
}
