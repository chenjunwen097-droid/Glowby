import { evaluateAccess, type AccessTier } from '../auth/permissions';

export type MaMaiAction = 'send' | 'voice_transcribe' | 'open_preferences';

export type MaMaiAccessDecision =
  | { kind: 'allow' }
  | {
      kind: 'login_gate';
      route: string;
      title: string;
      message: string;
      showDemoPreview: true;
    };

/**
 * Three-tier gating for MaMai (spec.md §2.2): guests get the graceful login
 * interception card plus a demo placeholder preview; registered-but-unpaired
 * and paired users both get real SSE chat + 2-zone voice-to-text.
 */
export function decideMaMaiAction(tier: AccessTier, action: MaMaiAction): MaMaiAccessDecision {
  const protectedAction = action === 'open_preferences' ? 'mamai_preferences' : 'mamai_chat';
  const decision = evaluateAccess(tier, protectedAction, '/mamai');
  if (decision.outcome === 'redirect_login' && decision.route && decision.title && decision.message) {
    return {
      kind: 'login_gate',
      route: decision.route,
      title: decision.title,
      message: decision.message,
      showDemoPreview: true,
    };
  }
  return { kind: 'allow' };
}

/** Guest demo placeholder preview — clearly labelled, never saved (spec.md §2.2). */
export const DEMO_PREVIEW_MESSAGES: readonly { role: 'user' | 'mamai'; text: string }[] = [
  { role: 'user', text: '（演示）他今天回消息好慢，我有点不安。' },
  {
    role: 'mamai',
    text: '（演示）等消息的时候不安很正常。我们可以先分清：是发生了什么，还是担心发生了什么？登录后我就能陪你慢慢聊。',
  },
];

const ICEBREAKER_GROUPS: readonly (readonly string[])[] = [
  ['今天有点想 TA，但不知道怎么开口', '最近我们聊天总有点紧绷', '想把一句心里话说得温和一点'],
  ['异地久了，怎样保持亲近感？', '我刚才说话有点冲，想补救一下', '帮我想一句睡前晚安'],
  ['TA 好像心情不好，我该怎么陪？', '我们为小事吵了一架', '想给 TA 一个小惊喜，帮我想想'],
];

export function pickIcebreakers(groupIndex: number): {
  prompts: string[];
  nextGroupIndex: number;
} {
  const normalized =
    ((Math.trunc(groupIndex) % ICEBREAKER_GROUPS.length) + ICEBREAKER_GROUPS.length) %
    ICEBREAKER_GROUPS.length;
  return {
    prompts: [...ICEBREAKER_GROUPS[normalized]],
    nextGroupIndex: normalized + 1,
  };
}
