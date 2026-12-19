import { describe, expect, test } from '@jest/globals';
import {
  createPolaroidDetailSession,
  editPolaroidDraft,
  isPolaroidDraftDirty,
  resolvePolaroidSaveNote,
  syncPolaroidDetailSession,
  togglePolaroidFlip,
} from '../src/state/polaroidDetail';
import { POLAROID_NOTE_MAX_CHARS, type RoomPrintDto } from '../src/state/room';

const makePrint = (overrides: Partial<RoomPrintDto> = {}): RoomPrintDto => ({
  id: 'print-1',
  slotIndex: 3,
  sourceType: 'memory',
  sourceId: 'mem-1',
  photoUrl: null,
  thumbnailWidth: 512,
  thumbnailHeight: 384,
  note: '原始手记',
  authorId: 'me',
  createdAt: '2026-12-19T00:00:00.000Z',
  ...overrides,
});

describe('PolaroidDetailSheet draft session guard', () => {
  test('same-id external note update while editing keeps the draft and stays flipped', () => {
    const print = makePrint();
    let session = createPolaroidDetailSession(print);
    session = togglePolaroidFlip(session, print);
    session = editPolaroidDraft(session, '我正在写的新手记');

    const external = makePrint({ note: '对方刚改的手记' });
    session = syncPolaroidDetailSession(session, external);

    expect(session.flipped).toBe(true);
    expect(session.draftNote).toBe('我正在写的新手记');
    expect(isPolaroidDraftDirty(session)).toBe(true);
    expect(resolvePolaroidSaveNote(session, external)).toBe('我正在写的新手记');
  });

  test('same-id external update while flipped but untouched keeps the entry snapshot', () => {
    const print = makePrint();
    let session = togglePolaroidFlip(createPolaroidDetailSession(print), print);

    const external = makePrint({ note: '对方刚改的手记' });
    session = syncPolaroidDetailSession(session, external);

    expect(session.flipped).toBe(true);
    expect(session.draftNote).toBe('原始手记');
    // Saving without local edits must not overwrite the newer external note
    // with the stale entry snapshot.
    expect(resolvePolaroidSaveNote(session, external)).toBe('对方刚改的手记');
  });

  test('same-id external update on the front with a clean draft syncs the draft', () => {
    const print = makePrint();
    let session = createPolaroidDetailSession(print);

    const external = makePrint({ note: '对方刚改的手记' });
    session = syncPolaroidDetailSession(session, external);

    expect(session.flipped).toBe(false);
    expect(session.draftNote).toBe('对方刚改的手记');
    expect(isPolaroidDraftDirty(session)).toBe(false);
  });

  test('dirty draft flipped back to the front survives an external update', () => {
    const print = makePrint();
    let session = togglePolaroidFlip(createPolaroidDetailSession(print), print);
    session = editPolaroidDraft(session, '还没保存的草稿');
    session = togglePolaroidFlip(session, print);

    session = syncPolaroidDetailSession(session, makePrint({ note: '对方刚改的手记' }));

    expect(session.flipped).toBe(false);
    expect(session.draftNote).toBe('还没保存的草稿');
  });

  test('entering edit snapshots the latest note; re-entering with a dirty draft resumes it', () => {
    const print = makePrint();
    let session = createPolaroidDetailSession(print);
    const external = makePrint({ note: '对方刚改的手记' });
    session = syncPolaroidDetailSession(session, external);

    session = togglePolaroidFlip(session, external);
    expect(session.draftNote).toBe('对方刚改的手记');

    session = editPolaroidDraft(session, '我的草稿');
    session = togglePolaroidFlip(session, external);
    session = togglePolaroidFlip(session, makePrint({ note: '对方又改了一次' }));
    expect(session.flipped).toBe(true);
    expect(session.draftNote).toBe('我的草稿');
  });

  test('flipping to the front with a clean draft syncs an update received while editing', () => {
    const print = makePrint();
    let session = togglePolaroidFlip(createPolaroidDetailSession(print), print);
    const external = makePrint({ note: '对方刚改的手记' });
    session = syncPolaroidDetailSession(session, external);

    session = togglePolaroidFlip(session, external);

    expect(session.flipped).toBe(false);
    expect(session.draftNote).toBe('对方刚改的手记');
    expect(resolvePolaroidSaveNote(session, external)).toBe('对方刚改的手记');
  });

  test('switching to another print id resets flip and draft, even in the same slot', () => {
    const print = makePrint();
    let session = togglePolaroidFlip(createPolaroidDetailSession(print), print);
    session = editPolaroidDraft(session, '上一张的草稿');

    const other = makePrint({ id: 'print-2', note: '另一张的手记' });
    session = syncPolaroidDetailSession(session, other);

    expect(session.printId).toBe('print-2');
    expect(session.flipped).toBe(false);
    expect(session.draftNote).toBe('另一张的手记');
    expect(isPolaroidDraftDirty(session)).toBe(false);
  });

  test('closing discards the draft; reopening the same print snapshots the latest note', () => {
    const print = makePrint();
    let session = togglePolaroidFlip(createPolaroidDetailSession(print), print);
    session = editPolaroidDraft(session, '放弃的草稿');

    session = syncPolaroidDetailSession(session, null);
    expect(session.printId).toBeNull();
    expect(session.flipped).toBe(false);
    expect(session.draftNote).toBe('');

    session = syncPolaroidDetailSession(session, makePrint({ note: '最新手记' }));
    expect(session.flipped).toBe(false);
    expect(session.draftNote).toBe('最新手记');
  });

  test('syncing an unchanged print returns the same session (no render loop)', () => {
    const print = makePrint();
    const session = createPolaroidDetailSession(print);
    expect(syncPolaroidDetailSession(session, makePrint())).toBe(session);
    const editing = editPolaroidDraft(togglePolaroidFlip(session, print), '草稿');
    expect(syncPolaroidDetailSession(editing, makePrint({ note: '外部更新' }))).toBe(editing);
  });

  test('editing still clamps the draft to the note length cap', () => {
    const print = makePrint();
    const session = editPolaroidDraft(
      createPolaroidDetailSession(print),
      '字'.repeat(POLAROID_NOTE_MAX_CHARS + 10),
    );
    expect(session.draftNote).toHaveLength(POLAROID_NOTE_MAX_CHARS);
  });
});
