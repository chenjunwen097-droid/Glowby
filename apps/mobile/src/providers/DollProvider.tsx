import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { DOLL_LIGHT_KIND } from '../state/dollLight';
import type { DollLightState } from '../theme/tokens';
import { useAuth } from './AuthProvider';

export interface DollContextValue {
  myState: DollLightState;
  partnerState: DollLightState;
  /** False until a real partner-state source reports; home shows 待同步 meanwhile (#60). */
  partnerStateKnown: boolean;
  dndEnabled: boolean;
  /** 守夜中寄存的想念（#63）：关守夜后由灯语页补呈现一次双脉。 */
  missPending: boolean;
  brightnessPercent: number;
  setMyState: (state: DollLightState) => void;
  setPartnerState: (state: DollLightState) => void;
  setDndEnabled: (enabled: boolean) => void;
  setMissPending: (pending: boolean) => void;
  setBrightnessPercent: (percent: number) => void;
}

const DollContext = createContext<DollContextValue | null>(null);

export interface DollProviderProps {
  children: ReactNode;
}

export function DollProvider({ children }: DollProviderProps) {
  const { user, tier, guestSandbox } = useAuth();
  const [myState, setMyStateRaw] = useState<DollLightState>('idle');
  const [partnerState, setPartnerStateRaw] = useState<DollLightState>('lost');
  const [partnerStateKnown, setPartnerStateKnown] = useState(false);
  const [dndEnabled, setDndEnabled] = useState(false);
  const [missPending, setMissPending] = useState(false);
  const [brightnessPercent, setBrightnessPercentRaw] = useState(80);
  const [sandboxTick, setSandboxTick] = useState(0);

  // Reset authenticated doll state whenever the active user changes so guest/prior state never leaks.
  useEffect(() => {
    setMyStateRaw('idle');
    setPartnerStateRaw('lost');
    setPartnerStateKnown(false);
    setDndEnabled(false);
    setMissPending(false);
    setBrightnessPercentRaw(80);
  }, [user?.id]);

  const setMyState = useCallback(
    (next: DollLightState) => {
      // 只有真状态可写：想念是事件、失联/待配对是系统态、守夜是覆盖开关，
      // 接线后也不能把它们写成真状态。
      if (DOLL_LIGHT_KIND[next] !== 'state') {
        return;
      }
      if (tier === 'guest') {
        guestSandbox.setDollState(next);
        setSandboxTick((t) => t + 1);
        return;
      }
      setMyStateRaw(next);
    },
    [tier, guestSandbox],
  );

  const setPartnerState = useCallback((next: DollLightState) => {
    setPartnerStateRaw(next);
    setPartnerStateKnown(true);
  }, []);

  const setBrightnessPercent = useCallback((percent: number) => {
    const clamped = Math.max(10, Math.min(100, Math.round(percent)));
    setBrightnessPercentRaw(clamped);
  }, []);

  const effectiveMyState = useMemo(
    () => (tier === 'guest' ? guestSandbox.getSnapshot().dollState : myState),
    [tier, guestSandbox, myState, sandboxTick],
  );
  const effectivePartnerState: DollLightState =
    tier === 'paired' && partnerStateKnown ? partnerState : 'idle';

  const value = useMemo<DollContextValue>(
    () => ({
      myState: effectiveMyState,
      partnerState: effectivePartnerState,
      partnerStateKnown: tier === 'paired' && partnerStateKnown,
      dndEnabled,
      missPending,
      brightnessPercent,
      setMyState,
      setPartnerState,
      setDndEnabled,
      setMissPending,
      setBrightnessPercent,
    }),
    [
      effectiveMyState,
      effectivePartnerState,
      tier,
      partnerStateKnown,
      setPartnerState,
      dndEnabled,
      missPending,
      brightnessPercent,
      setMyState,
      setBrightnessPercent,
    ],
  );

  return <DollContext.Provider value={value}>{children}</DollContext.Provider>;
}

export function useDoll(): DollContextValue {
  const ctx = useContext(DollContext);
  if (!ctx) {
    throw new Error('useDoll must be used inside DollProvider');
  }
  return ctx;
}
