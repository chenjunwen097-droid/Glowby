import { ComposerBase, type ComposerBaseProps } from './ComposerBase';

export type AgentComposerProps = Omit<
  ComposerBaseProps,
  'variant' | 'onSendVoice' | 'onToolAction'
>;

/**
 * MaMai / bilateral-mediation composer (simplified): only
 * none/keyboard/voice. Emoji and tool panels can never open — the buttons
 * are not rendered and the state machine ignores their events — and voice
 * uses the 2-zone release-to-transcribe overlay.
 */
export function AgentComposer(props: AgentComposerProps) {
  return <ComposerBase {...props} variant="agent" />;
}
