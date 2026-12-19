import { ComposerBase, type ComposerBaseProps } from './ComposerBase';

export type MessageComposerProps = Omit<ComposerBaseProps, 'variant'>;

/**
 * Partner-chat composer (full): none/keyboard/emoji/toolbar/voice,
 * holdSlot equal-height panel handoff, 2x2 tool panel
 * (相册/拍照/文件/双边沟通) and the 3-zone hold-to-talk overlay.
 */
export function MessageComposer(props: MessageComposerProps) {
  return <ComposerBase {...props} variant="full" />;
}
