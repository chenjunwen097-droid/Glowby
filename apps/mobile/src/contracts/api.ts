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
  /** Backend object key (avatar_key); a downloadable URL needs media presign. */
  avatarKey?: string | null;
  gender?: 'female' | 'male' | 'other' | null;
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
  | {
      type: 'meta';
      conversationId: string | null;
      messageId: string | null;
      clientRequestId: string | null;
    }
  | { type: 'delta'; text: string; safetyCard?: boolean }
  | { type: 'done'; text?: string; structuredBlocks?: unknown[]; safetyCard?: boolean }
  | { type: 'error'; code: string; message: string };

export type RealtimeEventType =
  | 'message.new'
  | 'message.updated'
  | 'message.read'
  | 'resync'
  | 'doll_light'
  | 'relationship.state_card'
  | 'relationship.conflict_prompt'
  | 'bilateral.invite'
  | 'bilateral.accept'
  | 'room.copresence'
  | 'room.atmosphere_updated'
  | 'room.lamp_resonance'
  | 'room.print_added'
  | 'room.print_removed'
  | 'review.share_invited'
  | 'review.share_accepted'
  | 'review.visibility_changed'
  // Owner-only channel (`/api/v1/users/live/{user_id}`): device events never
  // reach the partner's couple channel.
  | 'device.state'
  | 'device.tentative_alert';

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

/** Bound conflict-voice node for the signed-in user (`GET /api/v1/doll/device`). */
export interface DollBindingDto {
  coupleId: string;
  userId: string;
  deviceId: string;
  deviceLabel: string | null;
  slot: 'A' | 'B';
  online: boolean | number;
  breathing: boolean | number;
  dnd: boolean | number;
  lastSeenAt: number | null;
  boundAt: number | null;
}

export interface DollDeviceResponse {
  binding: DollBindingDto | null;
}

export interface DollCommandResponse {
  active: boolean;
  published: string[];
}
