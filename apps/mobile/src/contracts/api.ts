import type { EmotionKey } from '../assets/placeholderSpec';
import type { DollLightState } from '../theme/tokens';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt?: string | null;
}

export interface UserProfile {
  id: string;
  email: string;
  nickname: string;
  avatarUrl: string | null;
  vocalEmotionEnabled: boolean;
  roomCopresenceEnabled: boolean;
}

export type UnbindCooldownStatus = 'active' | 'cooling_down' | 'released';

export interface UnbindCooldownState {
  status: UnbindCooldownStatus;
  unlinkedAt: string | null;
  purgeAfterAt: string | null;
  initiatedByUserId: string | null;
}

export interface CoupleInfo {
  id: string;
  partnerId: string;
  partnerNickname: string;
  partnerAvatarUrl: string | null;
  myMonitoringConsentAt: string | null;
  partnerMonitoringConsentAt: string | null;
  cooldown: UnbindCooldownState;
}

export interface StatusCardDto {
  id: string;
  authorId: string;
  emotion: EmotionKey;
  note: string;
  photoUrl: string | null;
  createdAt: string;
  expiresAt: string;
}

export type MessageType =
  | 'text'
  | 'voice'
  | 'image'
  | 'video'
  | 'file'
  | 'sticker'
  | 'capsule';

export interface CapsuleMetadata {
  capsuleSealed: boolean;
  scheduledDeliverAt: string | null;
  deliveredAt: string | null;
  capsuleOpenedAt: string | null;
  capsuleArchivedAt: string | null;
  emotion: EmotionKey | null;
  hasVoice: boolean;
  audioUrl: string | null;
  transcript: string | null;
}

export interface MessageDto {
  id: string;
  coupleId: string;
  senderId: string;
  messageType: MessageType;
  content: string | null;
  mediaUrl: string | null;
  source: 'chat' | 'mediation';
  mediationSessionId: string | null;
  replyToId: string | null;
  createdAt: string;
  editedAt: string | null;
  recalledAt: string | null;
  favoriteAt: string | null;
  memoryRemovedAt?: string | null;
  capsule: CapsuleMetadata | null;
}

export type MaMaiSseEvent =
  | { type: 'meta'; conversationId: string; messageId: string; clientRequestId: string }
  | { type: 'delta'; text: string }
  | { type: 'done'; structuredBlocks?: unknown[]; safetyCard?: boolean }
  | { type: 'error'; code: string; message: string };

export type RealtimeEventType =
  | 'message.new'
  | 'message.read'
  | 'doll_light'
  | 'relationship.state_card'
  | 'relationship.conflict_prompt'
  | 'bilateral.invite'
  | 'bilateral.accept'
  | 'room.copresence'
  | 'room.atmosphere_updated'
  | 'room.lamp_resonance'
  | 'room.print_added'
  | 'room.print_removed';

export interface RealtimeEventEnvelope<T = unknown> {
  seq: number;
  type: RealtimeEventType;
  coupleId: string;
  timestamp: string;
  payload: T;
}

export type RoomAtmosphere =
  | 'morning_glow'
  | 'sunny_afternoon'
  | 'sunset_blush'
  | 'warm_lamp'
  | 'rainy_night';

export interface DollLightSnapshot {
  state: DollLightState;
  dndEnabled: boolean;
  brightnessPercent: number;
  rev: number;
  updatedAt: string;
}
