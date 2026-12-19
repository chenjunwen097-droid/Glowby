import { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  MESSAGE_ACTION_LABELS,
  UNDERSTANDING_FEEDBACK_LABELS,
  getMessageActions,
  type ChatMessage,
  type MessageAction,
} from '../../state/partnerChat';
import { useThemeTokens } from '../../theme';
import {
  ARROW_SIZE,
  computeMessageMenuPosition,
  type MessageAnchorRect,
} from './messageMenuLayout';

export interface MessageActionSheetProps {
  message: ChatMessage | null;
  anchor?: MessageAnchorRect | null;
  isOwn?: boolean;
  viewerId: string;
  nowMs?: number;
  onClose: () => void;
  onAction: (action: MessageAction, message: ChatMessage) => void;
  onUnderstandingFeedback: (label: string, message: ChatMessage) => void;
}

const DEFAULT_MENU_WIDTH = 264;

/**
 * WeChat-style anchored long-press popover (`spec.md` §2.3.7 & §6.2).
 * Appears ABOVE the pressed message bubble by default; flips BELOW when the
 * bubble is near the top header/status bar. Fully opaque background prevents
 * underlying message text from ghosting through.
 */
export function MessageActionSheet({
  message,
  anchor = null,
  isOwn = false,
  viewerId,
  nowMs,
  onClose,
  onAction,
  onUnderstandingFeedback,
}: MessageActionSheetProps) {
  const tokens = useThemeTokens();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const [menuSize, setMenuSize] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    setMenuSize(null);
  }, [message?.id]);

  const now = nowMs ?? Date.now();
  const actions = message ? getMessageActions(message, viewerId, now) : [];
  const showFeedback = actions.includes('understanding_feedback');
  const rowActions = actions.filter((a) => a !== 'understanding_feedback');

  const menuWidth = Math.min(DEFAULT_MENU_WIDTH, Math.max(220, screen.width - 24));
  const position =
    anchor && menuSize
      ? computeMessageMenuPosition({
          anchor,
          menuSize,
          screen,
          insets,
          isOwn,
          headerHeight: 56,
        })
      : null;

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
            onLayout={(e) => {
              const { width, height } = e.nativeEvent.layout;
              if (width > 0 && height > 0) {
                setMenuSize((prev) =>
                  prev && prev.width === width && prev.height === height
                    ? prev
                    : { width, height },
                );
              }
            }}
            style={[
              styles.popover,
              {
                width: menuWidth,
                backgroundColor: tokens.overlayOpaqueBg,
                borderColor: tokens.l1Border,
              },
              position
                ? { left: position.left, top: position.top }
                : anchor
                  ? styles.measuring
                  : styles.centeredFallback,
            ]}
          >
            {position?.placement === 'below' ? (
              <View
                pointerEvents="none"
                style={[
                  styles.arrow,
                  styles.arrowTop,
                  {
                    left: position.arrowLeft,
                    backgroundColor: tokens.overlayOpaqueBg,
                    borderColor: tokens.l1Border,
                  },
                ]}
              />
            ) : null}

            <View style={styles.actionGrid}>
              {rowActions.map((action) => {
                const destructive = action === 'recall' || action === 'delete';
                return (
                  <Pressable
                    key={action}
                    accessibilityLabel={MESSAGE_ACTION_LABELS[action]}
                    onPress={() => onAction(action, message)}
                    style={[styles.gridItem, { borderColor: tokens.l1Border }]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.actionText,
                        { color: destructive ? '#E26A5A' : tokens.textPrimary },
                      ]}
                    >
                      {action === 'favorite' && message.favoriteAt
                        ? '取消收藏'
                        : MESSAGE_ACTION_LABELS[action]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {showFeedback ? (
              <View style={[styles.feedbackWrap, { borderTopColor: tokens.l1Border }]}>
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
                      <Text style={[styles.feedbackText, { color: tokens.textAccent }]}>
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {position?.placement === 'above' ? (
              <View
                pointerEvents="none"
                style={[
                  styles.arrow,
                  styles.arrowBottom,
                  {
                    left: position.arrowLeft,
                    backgroundColor: tokens.overlayOpaqueBg,
                    borderColor: tokens.l1Border,
                  },
                ]}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  popover: {
    position: 'absolute',
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 8,
    shadowColor: '#000',
    shadowOpacity: 0.32,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 12,
  },
  measuring: {
    opacity: 0,
    left: 12,
    top: 12,
  },
  centeredFallback: {
    left: '15%',
    top: '38%',
  },
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  gridItem: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  feedbackWrap: {
    gap: 6,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  feedbackLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  feedbackRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  feedbackChip: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  feedbackText: {
    fontSize: 11,
    fontWeight: '600',
  },
  arrow: {
    position: 'absolute',
    width: ARROW_SIZE,
    height: ARROW_SIZE,
    transform: [{ rotate: '45deg' }],
  },
  arrowTop: {
    top: -ARROW_SIZE / 2,
    borderLeftWidth: 1,
    borderTopWidth: 1,
  },
  arrowBottom: {
    bottom: -ARROW_SIZE / 2,
    borderRightWidth: 1,
    borderBottomWidth: 1,
  },
});
