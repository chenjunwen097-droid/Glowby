import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { getConfiguredAuthClient } from '../auth/authClient';
import type { RoomAtmosphere } from '../contracts/api';
import {
  POLAROID_NOTE_MAX_CHARS,
  applyRoomRealtimeEvent,
  createDemoRoomPrints,
  createInitialRoomSnapshot,
  planPhotoWallAdd,
  removePhotoWallPrint,
  type PlanPhotoWallAddInput,
  type PlanPhotoWallAddResult,
  type RoomPrintDto,
  type RoomSnapshot,
} from '../state/room';
import { unixSecondsToIso } from '../transport/contract';
import { useAuth } from './AuthProvider';
import { useCouple } from './CoupleProvider';
import { useGlobalRealtime } from './GlobalRealtimeProvider';

function mapRoomPhotoRow(row: Record<string, unknown>, coupleId: string): RoomPrintDto | null {
  const slotIndex = Number(row.wall_slot_index ?? row.slot_index ?? row.slotIndex);
  if (!Number.isInteger(slotIndex) || slotIndex < 1 || slotIndex > 30) return null;
  const createdRaw = row.created_at ?? row.createdAt;
  const createdAt =
    typeof createdRaw === 'number'
      ? (unixSecondsToIso(createdRaw) ?? new Date().toISOString())
      : typeof createdRaw === 'string'
        ? createdRaw
        : new Date().toISOString();
  const sourceTypeRaw = String(row.source_type ?? row.sourceType ?? 'upload');
  const sourceType: RoomPrintDto['sourceType'] =
    sourceTypeRaw === 'status_card' || sourceTypeRaw === 'memory' ? sourceTypeRaw : 'upload';
  return {
    id: typeof row.id === 'string' ? row.id : `${coupleId}:${slotIndex}`,
    slotIndex,
    sourceType,
    sourceId: typeof row.source_id === 'string' ? row.source_id : null,
    photoUrl: null,
    thumbnailWidth: 512,
    thumbnailHeight: 384,
    note: typeof row.note === 'string' ? row.note : '',
    authorId: String(row.author_id ?? row.authorId ?? ''),
    createdAt,
  };
}

export interface RoomContextValue {
  snapshot: RoomSnapshot;
  selfInRoom: boolean;
  warmPulseToken: number;
  enterRoom: () => void;
  leaveRoom: () => void;
  setAtmosphere: (atmosphere: RoomAtmosphere) => void;
  triggerWarmLamp: () => void;
  addDarkroomPrint: (input: Omit<PlanPhotoWallAddInput, 'authorId' | 'id'>) => PlanPhotoWallAddResult;
  removeWallPrint: (slotIndex: number) => RoomPrintDto | null;
  updatePrintNote: (slotIndex: number, note: string) => void;
}

const RoomContext = createContext<RoomContextValue | null>(null);

export interface RoomProviderProps {
  children: ReactNode;
}

export function RoomProvider({ children }: RoomProviderProps) {
  const { user, tier } = useAuth();
  const { couple, isPaired } = useCouple();
  const { subscribe } = useGlobalRealtime();

  const authClient = getConfiguredAuthClient();
  const liveEnabled = Boolean(authClient && tier === 'paired' && isPaired && couple);

  const [snapshot, setSnapshot] = useState<RoomSnapshot>(() =>
    createInitialRoomSnapshot({
      atmosphere: 'warm_lamp',
      prints: createDemoRoomPrints(),
    }),
  );
  const [selfInRoom, setSelfInRoom] = useState(false);
  const [warmPulseToken, setWarmPulseToken] = useState(0);

  const refreshRoom = useCallback(async () => {
    if (!liveEnabled || !authClient || !couple) return;
    try {
      const data = await authClient.apiClient.request<{
        state?: Record<string, unknown> | null;
        photos?: Array<Record<string, unknown>>;
      }>({
        method: 'GET',
        path: '/api/v1/room',
      });
      const stateRow = data?.state ?? null;
      const atmosphere = (
        typeof stateRow?.atmosphere === 'string' ? stateRow.atmosphere : 'warm_lamp'
      ) as RoomAtmosphere;
      const lampBy =
        typeof stateRow?.lamp_lit_by_user_id === 'string' ? stateRow.lamp_lit_by_user_id : null;
      const lampAtRaw = stateRow?.lamp_lit_at;
      const lampAt =
        typeof lampAtRaw === 'number'
          ? unixSecondsToIso(lampAtRaw)
          : typeof lampAtRaw === 'string'
            ? lampAtRaw
            : null;
      const prints = Array.isArray(data?.photos)
        ? data.photos
            .map((row) => mapRoomPhotoRow(row, couple.id))
            .filter((item): item is RoomPrintDto => item !== null)
        : [];
      setSnapshot((prev) => ({
        ...prev,
        atmosphere,
        lastLampLitByUserId: lampBy,
        lastLampLitAt: lampAt,
        prints,
      }));
    } catch {
      // Keep current snapshot on transient failure.
    }
  }, [liveEnabled, authClient, couple]);

  // Reset room state on identity change so guest sandbox data never migrates on login.
  useEffect(() => {
    setSnapshot(
      createInitialRoomSnapshot({
        atmosphere: 'warm_lamp',
        prints: tier === 'paired' ? [] : createDemoRoomPrints(),
      }),
    );
    setSelfInRoom(false);
    if (liveEnabled) {
      void refreshRoom();
    }
  }, [user?.id, tier, liveEnabled, refreshRoom]);

  // Subscribe to `/room/live` compatible events on the shared realtime bus.
  useEffect(() => {
    return subscribe((event) => {
      if ((event.type as string) === 'resync' && liveEnabled) {
        void refreshRoom();
        return;
      }
      if (!event.type.startsWith('room.')) return;
      setSnapshot((prev) => applyRoomRealtimeEvent(prev, event));
      if (event.type === 'room.lamp_resonance') {
        setWarmPulseToken((n) => n + 1);
      }
    });
  }, [subscribe, liveEnabled, refreshRoom]);

  const enterRoom = useCallback(() => {
    setSelfInRoom(true);
    if (liveEnabled) {
      void refreshRoom();
    }
  }, [liveEnabled, refreshRoom]);

  const leaveRoom = useCallback(() => {
    setSelfInRoom(false);
  }, []);

  const setAtmosphere = useCallback(
    (atmosphere: RoomAtmosphere) => {
      setSnapshot((prev) => ({ ...prev, atmosphere }));
      if (liveEnabled && authClient) {
        void authClient.apiClient
          .request({
            method: 'POST',
            path: '/api/v1/room/atmosphere',
            body: { atmosphere },
          })
          .catch(() => {
            // Non-fatal optimistic update; next refresh reconciles.
          });
      }
    },
    [liveEnabled, authClient],
  );

  const triggerWarmLamp = useCallback(() => {
    const nowIso = new Date().toISOString();
    setWarmPulseToken((n) => n + 1);
    setSnapshot((prev) => ({
      ...prev,
      lastLampLitByUserId: user?.id ?? 'guest-sandbox',
      lastLampLitAt: nowIso,
    }));
    if (liveEnabled && authClient) {
      void authClient.apiClient
        .request({
          method: 'POST',
          path: '/api/v1/room/lamp',
          body: {},
        })
        .catch(() => {
          // Non-fatal optimistic pulse.
        });
    }
  }, [user?.id, liveEnabled, authClient]);

  const addDarkroomPrint = useCallback(
    (input: Omit<PlanPhotoWallAddInput, 'authorId' | 'id'>): PlanPhotoWallAddResult => {
      const id = `print-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const result = planPhotoWallAdd(snapshot.prints, {
        ...input,
        id,
        authorId: user?.id ?? (isPaired ? 'me' : 'guest-sandbox'),
      });
      if (result.status === 'added' || result.status === 'replaced') {
        setSnapshot((prev) => ({ ...prev, prints: result.nextPrints }));
      }
      return result;
    },
    [snapshot.prints, user?.id, isPaired],
  );

  const removeWallPrint = useCallback(
    (slotIndex: number): RoomPrintDto | null => {
      const removed = removePhotoWallPrint(snapshot.prints, slotIndex);
      if (removed.removed) {
        setSnapshot((prev) => ({ ...prev, prints: removed.nextPrints }));
        if (liveEnabled && authClient) {
          void authClient.apiClient
            .request({
              method: 'POST',
              path: '/api/v1/room/prints',
              body: { wall_slot_index: slotIndex, remove: true },
            })
            .catch(() => {
              // Non-fatal optimistic removal; next refresh reconciles.
            });
        }
      }
      return removed.removed;
    },
    [snapshot.prints, liveEnabled, authClient],
  );

  const updatePrintNote = useCallback((slotIndex: number, note: string) => {
    const trimmed = note.trim().slice(0, POLAROID_NOTE_MAX_CHARS);
    setSnapshot((prev) => ({
      ...prev,
      prints: prev.prints.map((p) => (p.slotIndex === slotIndex ? { ...p, note: trimmed } : p)),
    }));
  }, []);

  const value = useMemo<RoomContextValue>(
    () => ({
      snapshot,
      selfInRoom,
      warmPulseToken,
      enterRoom,
      leaveRoom,
      setAtmosphere,
      triggerWarmLamp,
      addDarkroomPrint,
      removeWallPrint,
      updatePrintNote,
    }),
    [
      snapshot,
      selfInRoom,
      warmPulseToken,
      enterRoom,
      leaveRoom,
      setAtmosphere,
      triggerWarmLamp,
      addDarkroomPrint,
      removeWallPrint,
      updatePrintNote,
    ],
  );

  return <RoomContext.Provider value={value}>{children}</RoomContext.Provider>;
}

export function useRoom(): RoomContextValue {
  const ctx = useContext(RoomContext);
  if (!ctx) {
    throw new Error('useRoom must be used inside RoomProvider');
  }
  return ctx;
}
