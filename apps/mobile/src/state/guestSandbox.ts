import type { EmotionKey } from '../assets/placeholderSpec';
import type { AccessTier } from '../auth/permissions';
import type { DollLightState } from '../theme/tokens';

export interface GuestStatusCardDraft {
  emotion: EmotionKey;
  note: string;
  createdAt: string;
}

export interface GuestSandboxSnapshot {
  statusCard: GuestStatusCardDraft | null;
  dollState: DollLightState;
  welcomeCapsuleOpened: boolean;
}

export interface GuestSandboxStore {
  getSnapshot: () => GuestSandboxSnapshot;
  setDemoStatusCard: (input: { emotion: EmotionKey; note: string }) => void;
  clearDemoStatusCard: () => void;
  setDollState: (state: DollLightState) => void;
  markWelcomeCapsuleOpened: () => void;
  reset: () => void;
}

/**
 * Guest tier (`spec.md` §2.2) is strictly an in-memory sandbox:
 * nothing is persisted or migrated upon registration/login.
 */
export function shouldPersistState(tier: AccessTier): boolean {
  return tier !== 'guest';
}

const createInitialSnapshot = (): GuestSandboxSnapshot => ({
  statusCard: null,
  dollState: 'idle',
  welcomeCapsuleOpened: false,
});

export function createGuestSandboxStore(): GuestSandboxStore {
  let snapshot: GuestSandboxSnapshot = createInitialSnapshot();

  return {
    getSnapshot: () => snapshot,
    setDemoStatusCard: ({ emotion, note }) => {
      snapshot = {
        ...snapshot,
        statusCard: {
          emotion,
          note: note.slice(0, 120),
          createdAt: new Date().toISOString(),
        },
      };
    },
    clearDemoStatusCard: () => {
      snapshot = {
        ...snapshot,
        statusCard: null,
      };
    },
    setDollState: (dollState) => {
      snapshot = {
        ...snapshot,
        dollState,
      };
    },
    markWelcomeCapsuleOpened: () => {
      snapshot = {
        ...snapshot,
        welcomeCapsuleOpened: true,
      };
    },
    reset: () => {
      snapshot = createInitialSnapshot();
    },
  };
}
