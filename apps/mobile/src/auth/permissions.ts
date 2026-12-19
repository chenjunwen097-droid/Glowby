export type AccessTier = 'guest' | 'unpaired' | 'paired';

export type ProtectedAction =
  | 'status_card_text'
  | 'status_card_photo'
  | 'doll_light_preview'
  | 'doll_connect'
  | 'capsule_unseal'
  | 'capsule_send'
  | 'capsule_voice_stt'
  | 'mamai_chat'
  | 'mamai_preferences'
  | 'communication_guard'
  | 'partner_chat'
  | 'common_memories'
  | 'room_roam'
  | 'room_darkroom_print'
  | 'profile_edit'
  | 'pair_manage';

export type AccessOutcome = 'allow' | 'sandbox' | 'redirect_login' | 'redirect_pair';

export interface AccessDecision {
  tier: AccessTier;
  action: ProtectedAction;
  outcome: AccessOutcome;
  route: string | null;
  title: string | null;
  message: string | null;
}

const ACTION_MATRIX: Record<
  ProtectedAction,
  {
    guest: AccessOutcome;
    unpaired: AccessOutcome;
    paired: AccessOutcome;
    guestMessage: string;
    unpairedMessage: string;
  }
> = {
  status_card_text: {
    guest: 'sandbox',
    unpaired: 'sandbox',
    paired: 'allow',
    guestMessage: '当前为访客本机演示，状态卡不会同步给对方。',
    unpairedMessage: '当前为本机演示，未配对时状态卡不会同步给对方。',
  },
  status_card_photo: {
    guest: 'redirect_login',
    unpaired: 'redirect_pair',
    paired: 'allow',
    guestMessage: '登录后可为状态卡片添加照片（本机演示，不会同步）。',
    unpairedMessage: '配对后可为状态卡片添加照片（本机演示，不会同步给 TA）。',
  },
  doll_light_preview: {
    guest: 'sandbox',
    unpaired: 'sandbox',
    paired: 'allow',
    guestMessage: '当前为访客本机灯语演示，不会同步给对方。',
    unpairedMessage: '当前为本机灯语演示，未配对时不会同步给对方。',
  },
  doll_connect: {
    guest: 'redirect_login',
    unpaired: 'sandbox',
    paired: 'allow',
    guestMessage: '登录后可登记玩偶连接状态。',
    unpairedMessage: '绑定信息暂存本机，配对后正式记录。',
  },
  capsule_unseal: {
    guest: 'sandbox',
    unpaired: 'sandbox',
    paired: 'allow',
    guestMessage: '访客仅可体验内置演示「欢迎胶囊」。',
    unpairedMessage: '未配对前仅可体验内置演示「欢迎胶囊」。',
  },
  capsule_send: {
    guest: 'redirect_login',
    unpaired: 'sandbox',
    paired: 'allow',
    guestMessage: '登录后可封存情感胶囊（本机演示，不会同步给 TA）。',
    unpairedMessage: '当前可在本机模拟寄出，不会同步给 TA。',
  },
  capsule_voice_stt: {
    guest: 'redirect_login',
    unpaired: 'allow',
    paired: 'allow',
    guestMessage: '登录后可使用胶囊语音录制与转文字预览。',
    unpairedMessage: '已支持胶囊语音转文字预览。',
  },
  mamai_chat: {
    guest: 'redirect_login',
    unpaired: 'allow',
    paired: 'allow',
    guestMessage: '登录后即可与麦麦开启 1 对 1 私密对话。',
    unpairedMessage: '已支持麦麦私密对话与语音转文字。',
  },
  mamai_preferences: {
    guest: 'redirect_login',
    unpaired: 'allow',
    paired: 'allow',
    guestMessage: '登录后可管理你的个人沟通偏好与麦麦记忆。',
    unpairedMessage: '可先管理个人沟通偏好，沟通守护需配对后开启。',
  },
  communication_guard: {
    guest: 'redirect_login',
    unpaired: 'redirect_pair',
    paired: 'allow',
    guestMessage: '登录并配对后，可与伴侣共同开启麦麦沟通守护。',
    unpairedMessage: '需要先与伴侣完成配对，才能共同开启沟通守护与双边调解。',
  },
  partner_chat: {
    guest: 'redirect_login',
    unpaired: 'redirect_pair',
    paired: 'allow',
    guestMessage: '登录并配对后，即可与伴侣开启实时聊天。',
    unpairedMessage: '完成 6 位邀请码配对后，即可与伴侣实时聊天。',
  },
  common_memories: {
    guest: 'sandbox',
    unpaired: 'sandbox',
    paired: 'allow',
    guestMessage: '当前展示访客本机演示回忆条目，不会同步。',
    unpairedMessage: '当前为本机演示回忆，未配对时不会同步。',
  },
  room_roam: {
    guest: 'sandbox',
    unpaired: 'sandbox',
    paired: 'allow',
    guestMessage: '当前为访客本机沉浸房间漫游演示，不会同步。',
    unpairedMessage: '当前为本机沉浸房间演示，未配对时不会同步。',
  },
  room_darkroom_print: {
    guest: 'redirect_login',
    unpaired: 'redirect_pair',
    paired: 'allow',
    guestMessage: '登录并配对后，可使用暗房冲印与 30 张共享照片墙。',
    unpairedMessage: '完成配对后，即可在沉浸房间冲印拍立得至双人照片墙。',
  },
  profile_edit: {
    guest: 'redirect_login',
    unpaired: 'allow',
    paired: 'allow',
    guestMessage: '登录后可编辑个人资料与账号安全设置。',
    unpairedMessage: '已支持编辑个人资料。',
  },
  pair_manage: {
    guest: 'redirect_login',
    unpaired: 'allow',
    paired: 'allow',
    guestMessage: '登录后即可生成或输入 6 位邀请码完成配对。',
    unpairedMessage: '可随时输入或生成 6 位邀请码配对。',
  },
};

export function deriveAccessTier(input: {
  isAuthenticated: boolean;
  isPaired: boolean;
}): AccessTier {
  if (!input.isAuthenticated) {
    return 'guest';
  }
  return input.isPaired ? 'paired' : 'unpaired';
}

export function buildLoginRedirect(nextPath?: string | null): string {
  if (!nextPath || !nextPath.startsWith('/') || nextPath.startsWith('//')) {
    return '/(auth)/login';
  }
  return `/(auth)/login?next=${encodeURIComponent(nextPath)}`;
}

export function evaluateAccess(
  tier: AccessTier,
  action: ProtectedAction,
  nextPath?: string | null,
): AccessDecision {
  const entry = ACTION_MATRIX[action];
  const outcome = entry[tier];

  if (outcome === 'redirect_login') {
    return {
      tier,
      action,
      outcome,
      route: buildLoginRedirect(nextPath),
      title: '登录后即可使用',
      message: entry.guestMessage,
    };
  }

  if (outcome === 'redirect_pair') {
    return {
      tier,
      action,
      outcome,
      route: '/pairing',
      title: '配对后解锁双人功能',
      message: entry.unpairedMessage,
    };
  }

  return {
    tier,
    action,
    outcome,
    route: null,
    title: null,
    message: null,
  };
}
