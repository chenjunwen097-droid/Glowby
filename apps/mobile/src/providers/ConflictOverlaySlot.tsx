import type { ReactNode } from 'react';

export interface ConflictOverlaySlotProps {
  children?: ReactNode;
}

/**
 * Root-level slot for the non-modal global conflict floating overlay (`spec.md` §2.4).
 * TODO(FE-13): Mount ConflictFloatingOverlay implementation here.
 */
export function ConflictOverlaySlot({ children }: ConflictOverlaySlotProps) {
  return <>{children}</>;
}
