/**
 * Draft-session guard for the polaroid detail sheet (photo-wall back note).
 *
 * The sheet receives `print` from the room snapshot, which can refresh while
 * the user is editing (partner edit, realtime event, parent re-render with a
 * new note). Syncing the draft straight from props on every note change
 * wiped in-progress typing and kicked the card back to its front.
 *
 * Semantics:
 * - Identity is the print `id`. Switching to another id (or closing) resets
 *   flip + draft; reopening snapshots the latest note (cancel discards).
 * - Flipping to the back starts an edit session from a snapshot of the
 *   current note. While flipped, or while the draft is dirty, a same-id
 *   external note update never touches the draft or the flip state.
 * - On the front with a clean draft, external updates sync into the draft,
 *   so entering edit (or saving from the front) never uses a stale note.
 * - Saving a clean draft resolves to the latest external note instead of
 *   the entry snapshot, so a no-op save cannot overwrite a partner update.
 */

import { POLAROID_NOTE_MAX_CHARS, type RoomPrintDto } from './room';

export interface PolaroidDetailSession {
  printId: string | null;
  flipped: boolean;
  draftNote: string;
  /** Note the draft was snapshot from / last synced to; dirty = draft differs. */
  baseNote: string;
}

const CLOSED_SESSION: PolaroidDetailSession = {
  printId: null,
  flipped: false,
  draftNote: '',
  baseNote: '',
};

export function createPolaroidDetailSession(
  print: RoomPrintDto | null,
): PolaroidDetailSession {
  if (!print) return CLOSED_SESSION;
  return {
    printId: print.id,
    flipped: false,
    draftNote: print.note,
    baseNote: print.note,
  };
}

export function isPolaroidDraftDirty(session: PolaroidDetailSession): boolean {
  return session.draftNote !== session.baseNote;
}

/**
 * Reconcile the session with the latest `print` prop. Returns the same
 * session reference when nothing needs to change, so callers can adjust
 * state during render without looping.
 */
export function syncPolaroidDetailSession(
  session: PolaroidDetailSession,
  print: RoomPrintDto | null,
): PolaroidDetailSession {
  if (!print) {
    return session.printId === null ? session : CLOSED_SESSION;
  }
  if (print.id !== session.printId) {
    return createPolaroidDetailSession(print);
  }
  if (session.flipped || isPolaroidDraftDirty(session)) {
    return session;
  }
  if (session.draftNote === print.note && session.baseNote === print.note) {
    return session;
  }
  return { ...session, draftNote: print.note, baseNote: print.note };
}

export function togglePolaroidFlip(
  session: PolaroidDetailSession,
  print: RoomPrintDto,
): PolaroidDetailSession {
  if (print.id !== session.printId) {
    return createPolaroidDetailSession(print);
  }
  if (isPolaroidDraftDirty(session)) {
    // Resume / keep the unsaved draft; flipping is not cancel.
    return { ...session, flipped: !session.flipped };
  }
  // Clean draft: snapshot the latest note both when entering edit and when
  // returning to the front, so neither path acts on a stale note.
  return {
    ...session,
    flipped: !session.flipped,
    draftNote: print.note,
    baseNote: print.note,
  };
}

export function editPolaroidDraft(
  session: PolaroidDetailSession,
  text: string,
): PolaroidDetailSession {
  return { ...session, draftNote: text.slice(0, POLAROID_NOTE_MAX_CHARS) };
}

/** Note to persist on save: the draft if edited, else the latest external note. */
export function resolvePolaroidSaveNote(
  session: PolaroidDetailSession,
  print: RoomPrintDto,
): string {
  return isPolaroidDraftDirty(session) ? session.draftNote : print.note;
}
