import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@jest/globals';

/**
 * FE-07/FE-08 wiring guards. These are source-contract checks (no RN
 * renderer in the Jest baseline): they pin the two integration points so a
 * later refactor cannot silently drop back to placeholder content.
 */
const readApp = (rel: string) =>
  readFileSync(join(__dirname, '..', rel), 'utf8');

describe('MaMai wiring (FE-07 host + FE-08 content)', () => {
  test('conversation mounts MaMaiChatContent sheet variant with anchor preview', () => {
    const source = readApp('app/conversation.tsx');
    expect(source).toContain("from '../src/mamai'");
    expect(source).toContain('<MaMaiChatContent');
    expect(source).toContain('variant="sheet"');
    // Long-press context is shown as an anchor bar, never prefilled into
    // the MaMai composer draft.
    expect(source).toContain('anchorPreview={maMaiContext}');
    expect(source).not.toContain('initialDraft');
    expect(source).not.toContain('跟麦麦聊这句：');
    expect(source).not.toContain('麦麦对话内容区由 FE-08 接入');
    // Content renders its own header (avatar/新话题/守护与偏好); the host
    // title row must not duplicate it inside the drawer.
    expect(source).toContain('showHeader={false}');
    const host = readApp('src/components/conversation/MaMaiSheet.tsx');
    expect(host).toContain('showHeader');
    expect(host).toContain('sheetFlush');
  });

  test('messages MaMai entry navigates to /mamai after access check', () => {
    const source = readApp('app/(tabs)/messages.tsx');
    expect(source).toContain("requestAccess('mamai_chat', '/mamai')");
    expect(source).toContain("router.push('/mamai' as never)");
    expect(source).not.toContain('麦麦私密对话将在 FE-08 接入');
  });

  test('sheet content fills the host slot instead of claiming its own height', () => {
    const source = readApp('src/mamai/MaMaiChatContent.tsx');
    // Host MaMaiSheet owns the 85%-90% drawer height; nested content must
    // flex-fill the slot or the composer is pushed past the sheet bottom.
    expect(source).not.toContain('height: sheetContract.height');
    expect(source).toContain('sheetRoot');
  });
});
