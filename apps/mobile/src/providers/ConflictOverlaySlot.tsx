import type { ReactNode } from 'react';
import { ConflictFloatingOverlay } from '../components/ConflictFloatingOverlay';

export interface ConflictOverlaySlotProps {
  children?: ReactNode;
}

/**
 * Root-level slot for the non-modal global conflict floating overlay (`spec.md` §2.4).
 */
export function ConflictOverlaySlot({ children }: ConflictOverlaySlotProps) {
  return (
    <>
      {children}
      <ConflictFloatingOverlay />
    </>
  );
}
