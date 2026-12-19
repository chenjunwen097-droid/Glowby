import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  MESSAGE_ACTION_LABELS,
  UNDERSTANDING_FEEDBACK_LABELS,
  getMessageActions,
  quotePreviewFor,
  type ChatMessage,
  type MessageAction,
} from '../../state/partnerChat';
import { useThemeTokens } from '../../theme';

export interface MessageActionSheetProps {
  message: ChatMessage | null;
  viewerId: string;
  nowMs?: number;
  onClose: () => void;
  onAction: (action: MessageAction, message: ChatMessage) => void;
  onUnderstandingFeedback: (label: string, message: ChatMessage) => void;
}

/**
 * Long-press action overlay (`spec.md` §2.3.7). Fully opaque background so
 * the message stream never ghosts through (`spec.md` §6.2). Which actions
 * appear is decided by the pure rules in partnerChat.ts (ownership, 2m/15m
 * windows, delivered-capsule ban, sealed-capsule masking).
 */
export function MessageActionSheet({
  message,
  viewerId,
  nowMs,
  onClose,
  onAction,
  onUnderstandingFeedback,
}: MessageActionSheetProps) {
  const tokens = useThemeTokens();
  const now = nowMs ?? Date.now();
  const actions = message ? getMessageActions(message, viewerId, now) : [];
  const showFeedback = actions.includes('understanding_feedback');
  const rowActions = actions.filter((a) => a !== 'understanding_feedback');

  return (
    <Modal
      visible={message !== null}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <Pressable
          accessibilityLabel="关闭操作菜单"
          onPress={onClose}
          style={styles.backdrop}
        />
        {message ? (
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: tokens.overlayOpaqueBg,
                borderColor: tokens.l1Border,
              },
            ]}
          >
            <Text
              numberOfLines={2}
              style={[styles.preview, { color: tokens.textSecondary }]}
            >
              {quotePreviewFor(message, viewerId, now)}
            </Text>
            {rowActions.map((action) => (
              <Pressable
                key={action}
                accessibilityLabel={MESSAGE_ACTION_LABELS[action]}
                onPress={() => onAction(action, message)}
                style={styles.actionRow}
              >
                <Text
                  style={[
                    styles.actionText,
                    {
                      color:
                        action === 'recall' || action === 'delete'
                          ? '#E26A5A'
                          : tokens.textPrimary,
                    },
                  ]}
                >
                  {action === 'favorite' && message.favoriteAt
                    ? '取消收藏'
                    : MESSAGE_ACTION_LABELS[action]}
                </Text>
              </Pressable>
            ))}
            {showFeedback ? (
              <View style={styles.feedbackWrap}>
                <Text style={[styles.feedbackLabel, { color: tokens.textSecondary }]}>
                  理解反馈
                </Text>
                <View style={styles.feedbackRow}>
                  {UNDERSTANDING_FEEDBACK_LABELS.map((label) => (
                    <Pressable
                      key={label}
                      accessibilityLabel={label}
                      onPress={() => onUnderstandingFeedback(label, message)}
                      style={[
                        styles.feedbackChip,
                        {
                          borderColor: tokens.l1Border,
                          backgroundColor:
                            message.understandingFeedback === label
                              ? tokens.tabBarActiveBg
                              : tokens.surfaceL1Bg,
                        },
                      ]}
                    >
                      <Text
                        style={[styles.feedbackText, { color: tokens.textAccent }]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
            <Pressable
              accessibilityLabel="取消"
              onPress={onClose}
              style={styles.actionRow}
            >
              <Text style={[styles.actionText, { color: tokens.textSecondary }]}>
                取消
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  sheet: {
    borderTopWidth: 1,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 2,
  },
  preview: { fontSize: 13, lineHeight: 19, paddingVertical: 8 },
  actionRow: { paddingVertical: 13 },
  actionText: { fontSize: 16, fontWeight: '600' },
  feedbackWrap: { gap: 8, paddingVertical: 10 },
  feedbackLabel: { fontSize: 12, fontWeight: '600' },
  feedbackRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  feedbackChip: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  feedbackText: { fontSize: 13, fontWeight: '600' },
});
