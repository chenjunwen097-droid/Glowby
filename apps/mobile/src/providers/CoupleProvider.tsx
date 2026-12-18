import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { CoupleInfo, UnbindCooldownState } from '../contracts/api';
import { useAuth } from './AuthProvider';

export interface CoupleContextValue {
  couple: CoupleInfo | null;
  isPaired: boolean;
  unbindCooldown: UnbindCooldownState | null;
}

const CoupleContext = createContext<CoupleContextValue | null>(null);

export interface CoupleProviderProps {
  children: ReactNode;
}

export function CoupleProvider({ children }: CoupleProviderProps) {
  const { couple, tier } = useAuth();
  const value = useMemo<CoupleContextValue>(
    () => ({
      couple,
      isPaired: tier === 'paired' && couple !== null,
      unbindCooldown: couple?.cooldown ?? null,
    }),
    [couple, tier],
  );
  return <CoupleContext.Provider value={value}>{children}</CoupleContext.Provider>;
}

export function useCouple(): CoupleContextValue {
  const ctx = useContext(CoupleContext);
  if (!ctx) {
    throw new Error('useCouple must be used inside CoupleProvider');
  }
  return ctx;
}
