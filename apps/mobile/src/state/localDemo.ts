import type { AccessTier } from '../auth/permissions';

/**
 * AUDIT-01 (#60) honest-copy seam: surfaces that are not wired to the backend
 * yet (mediation, capsule, status card, doll light, room, memories, guard
 * switch) must label themselves as local-only demos instead of claiming
 * 已同步/已发布/已生效. Remove the banner (and this helper's callers) per
 * surface as real wiring lands in #18.
 *
 * Guest sandbox is distinguished from logged-in tiers: guest data is
 * ephemeral and never migrates on login, while a logged-in user is told the
 * feature simply is not synced yet.
 */
export function localDemoBannerText(tier: AccessTier, subject: string): string {
  if (tier === 'guest') {
    return `访客本机演示 · ${subject}只在这台设备上，不会同步给对方，登录后也不会迁移`;
  }
  if (tier === 'unpaired') {
    return `本机演示 · 未配对，${subject}只保存在本机，不会同步给对方`;
  }
  return `本机演示 · 后端接入前${subject}只保存在本机，不会同步给对方`;
}
