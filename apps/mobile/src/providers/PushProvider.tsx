import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

export interface PushContextValue {
  registrationId: string | null;
  setRegistrationId: (id: string | null) => void;
}

const PushContext = createContext<PushContextValue | null>(null);

export interface PushProviderProps {
  children: ReactNode;
}

export function PushProvider({ children }: PushProviderProps) {
  const [registrationId, setRegistrationId] = useState<string | null>(null);
  const value = useMemo(() => ({ registrationId, setRegistrationId }), [registrationId]);
  return <PushContext.Provider value={value}>{children}</PushContext.Provider>;
}

export function usePush(): PushContextValue {
  const ctx = useContext(PushContext);
  if (!ctx) {
    throw new Error('usePush must be used inside PushProvider');
  }
  return ctx;
}
