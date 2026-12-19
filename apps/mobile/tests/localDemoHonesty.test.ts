import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@jest/globals';
import { localDemoBannerText } from '../src/state/localDemo';
import { resolvePartnerLamp } from '../src/state/dollLight';
import { GUARD_STATUS_LABELS } from '../src/state/guardReview';

/**
 * AUDIT-01 (#60): before real wiring lands, every local-only surface must say
 * so honestly instead of claiming 已同步/已发布/已生效, and the home TA lamp
 * must show 待同步 instead of a constant 失联 grey.
 */

test('local demo banner distinguishes guest sandbox from logged-in tiers', () => {
  const guest = localDemoBannerText('guest', '情感胶囊');
  const unpaired = localDemoBannerText('unpaired', '情感胶囊');
  const paired = localDemoBannerText('paired', '情感胶囊');

  for (const text of [guest, unpaired, paired]) {
    expect(text).toContain('本机演示');
    expect(text).toContain('不会同步');
    expect(text).toContain('情感胶囊');
  }
  expect(guest).toContain('访客');
  expect(unpaired).toContain('未配对');
  expect(unpaired).not.toContain('访客');
  expect(paired).not.toContain('访客');
  expect(paired).not.toContain('未配对');
  expect(new Set([guest, unpaired, paired]).size).toBe(3);
});

test('home TA lamp shows 待同步/待配对 instead of constant 失联 grey', () => {
  // No real partner data source yet: paired must not render 失联.
  expect(resolvePartnerLamp('paired', 'lost', false)).toEqual({
    dotState: 'idle',
    label: 'TA · 待同步',
  });
  // Guest / unpaired have no partner yet: 待配对, also not 失联.
  expect(resolvePartnerLamp('guest', 'lost', false)).toEqual({
    dotState: 'idle',
    label: 'TA · 待配对',
  });
  expect(resolvePartnerLamp('unpaired', 'lost', false)).toEqual({
    dotState: 'idle',
    label: 'TA · 待配对',
  });
  // Once a real state is reported, render it faithfully (incl. real 失联).
  expect(resolvePartnerLamp('paired', 'home', true)).toEqual({
    dotState: 'home',
    label: 'TA · 在家',
  });
  expect(resolvePartnerLamp('paired', 'lost', true)).toEqual({
    dotState: 'lost',
    label: 'TA · 失联',
  });
});

test('guard status label claims 已生效 only now that consent is server-backed (#61)', () => {
  // AUDIT-01 (#60) banned this claim while consent was local-only; AUDIT-02
  // (#61) wired setMonitoringConsent + partner consent, so active is real.
  expect(GUARD_STATUS_LABELS.active).toBe('已生效');
});

const APP_DIR = path.resolve(__dirname, '..');

function readSource(rel: string): string {
  return fs.readFileSync(path.join(APP_DIR, rel), 'utf8');
}

/** Pages in #60 scope that must carry the local-demo banner. */
const BANNER_PAGES = [
  'app/mediation.tsx',
  'app/emotion/capsule.tsx',
  'app/emotion/capsule-result.tsx',
  'app/emotion/card.tsx',
  'app/emotion/card-preview.tsx',
  'app/doll/light.tsx',
  'app/room.tsx',
  'app/memories.tsx',
  // app/profile/mamai-settings.tsx left the list in #61: guard consent,
  // vocal-emotion and preferences are server-backed there now.
];

/** Fake-success claims that must not survive in the scoped files. */
const BANNED_CLAIMS: Record<string, string[]> = {
  'app/mediation.tsx': ['同步写入伴侣主聊天流', '已同步'],
  'app/emotion/capsule.tsx': ['已送达', '定时中'],
  'app/emotion/capsule-result.tsx': ['发送给 TA'],
  'app/emotion/card-preview.tsx': ['已发布', '彼此可见', '发布状态卡片', '正在发布'],
  'app/(tabs)/index.tsx': ['双方可见', '彼此可见'],
  'app/doll/light.tsx': ['已同步', '同步我的灯语'],
  'app/room.tsx': ['独自在房间'],
  'app/memories.tsx': ['发布状态卡片'],
  'src/auth/permissions.ts': ['伴侣端显示「失联」'],
  'src/components/CapsuleUnsealSheet.tsx': ['已送达'],
};

test('scoped pages carry the local-demo banner', () => {
  for (const rel of BANNER_PAGES) {
    expect(readSource(rel)).toContain('LocalDemoBanner');
  }
});

test('scoped files contain no fake-success claims', () => {
  for (const [rel, banned] of Object.entries(BANNED_CLAIMS)) {
    const source = readSource(rel);
    for (const phrase of banned) {
      expect(source).not.toContain(phrase);
    }
  }
});

test('home TA pill renders through resolvePartnerLamp', () => {
  expect(readSource('app/(tabs)/index.tsx')).toContain('resolvePartnerLamp');
});
