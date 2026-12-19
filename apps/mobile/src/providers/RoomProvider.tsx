import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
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
import { useAuth } from './AuthProvider';
import { useCouple } from './CoupleProvider';
import { useGlobalRealtime } from './GlobalRealtimeProvider';

export interface RoomContextValue {
  snapshot: RoomSnapshot;
  selfInRoom: boolean;
  vinylPlaying: boolean;
  warmPulseToken: number;
  enterRoom: () => void;
  leaveRoom: () => void;
  setAtmosphere: (atmosphere: RoomAtmosphere) => void;
  triggerWarmLamp: () => void;
  toggleVinyl: () => void;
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
  const { isPaired } = useCouple();
  const { subscribe } = useGlobalRealtime();

  const [snapshot, setSnapshot] = useState<RoomSnapshot>(() =>
    createInitialRoomSnapshot({
      atmosphere: 'warm_lamp',
      prints: createDemoRoomPrints(),
    }),
  );
  const [selfInRoom, setSelfInRoom] = useState(false);
  const [vinylPlaying, setVinylPlaying] = useState(true);
  const [warmPulseToken, setWarmPulseToken] = useState(0);

  // Reset room state on identity change so guest sandbox data never migrates on login.
  useEffect(() => {
    setSnapshot(
      createInitialRoomSnapshot({
        atmosphere: 'warm_lamp',
        prints: tier === 'paired' ? [] : createDemoRoomPrints(),
      }),
    );
    setSelfInRoom(false);
    setVinylPlaying(true);
  }, [user?.id, tier]);

  // Subscribe to `/room/live` compatible events on the shared realtime bus.
  useEffect(() => {
    return subscribe((event) => {
      if (!event.type.startsWith('room.')) return;
      setSnapshot((prev) => applyRoomRealtimeEvent(prev, event));
      if (event.type === 'room.lamp_resonance') {
        setWarmPulseToken((n) => n + 1);
      }
    });
  }, [subscribe]);

  const enterRoom = useCallback(() => {
    setSelfInRoom(true);
    // In V1 local/mock mode before BE handshake #4, leave backend WS connect for INT-M2-01.
  }, []);

  const leaveRoom = useCallback(() => {
    setSelfInRoom(false);
  }, []);

  const setAtmosphere = useCallback((atmosphere: RoomAtmosphere) => {
    setSnapshot((prev) => ({ ...prev, atmosphere }));
  }, []);

  const triggerWarmLamp = useCallback(() => {
    const nowIso = new Date().toISOString();
    setWarmPulseToken((n) => n + 1);
    setSnapshot((prev) => ({
      ...prev,
      lastLampLitByUserId: user?.id ?? 'guest-sandbox',
      lastLampLitAt: nowIso,
    }));
  }, [user?.id]);

  const toggleVinyl = useCallback(() => {
    setVinylPlaying((prev) => !prev);
  }, []);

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
      }
      return removed.removed;
    },
    [snapshot.prints],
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
      vinylPlaying,
      warmPulseToken,
      enterRoom,
      leaveRoom,
      setAtmosphere,
      triggerWarmLamp,
      toggleVinyl,
      addDarkroomPrint,
      removeWallPrint,
      updatePrintNote,
    }),
    [
      snapshot,
      selfInRoom,
      vinylPlaying,
      warmPulseToken,
      enterRoom,
      leaveRoom,
      setAtmosphere,
      triggerWarmLamp,
      toggleVinyl,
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
