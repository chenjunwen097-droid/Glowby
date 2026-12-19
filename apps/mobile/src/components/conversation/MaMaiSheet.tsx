import type { ReactNode } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { maMaiSheetHeight } from '../../state/partnerChat';
import { useThemeTokens } from '../../theme';

export interface MaMaiSheetProps {
  visible: boolean;
  onClose: () => void;
  /** 0.85–0.90 of screen height; clamped by maMaiSheetHeight. */
  heightFraction?: number;
  title?: string;
  /**
   * Host title row. Set false when children render their own header
   * (MaMaiChatContent sheet variant) to avoid a duplicated title bar.
   * The grabber stays visible either way.
   */
  showHeader?: boolean;
  /**
   * Content slot. FE-08 (#14) owns the MaMai conversation content
   * (SSE stream, structured blocks, AgentComposer); this host shell only
   * provides the drawer container, raise/close behaviour, height and the
   * opaque background. Do not implement SSE content here.
   */
  children?: ReactNode;
}

/**
 * MaMaiSheet host shell (`spec.md` §2.3.7): 85%–90% screen-height drawer
 * over the partner chat, leaving the underlying partner header visible
 * above it. The sheet background is fully opaque (overlayOpaqueBg) so no
 * underlying text ghosts through (`spec.md` §6.2).
 */
export function MaMaiSheet({
  visible,
  onClose,
  heightFraction,
  title = '麦麦 · 你的私密关系助手',
  showHeader = true,
  children,
}: MaMaiSheetProps) {
  const tokens = useThemeTokens();
  const { height: screenHeight } = useWindowDimensions();
  const sheetHeight = maMaiSheetHeight(screenHeight, heightFraction);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        {/* Top strip stays transparent so the partner header shows through. */}
        <Pressable
          accessibilityLabel="关闭麦麦抽屉"
          onPress={onClose}
          style={styles.backdrop}
        />
        <View
          style={[
            styles.sheet,
            {
              height: sheetHeight,
              backgroundColor: tokens.overlayOpaqueBg,
              borderColor: tokens.l1Border,
            },
          ]}
        >
          <View style={styles.header}>
            <View
              style={[styles.grabber, { backgroundColor: tokens.textSecondary }]}
            />
            {showHeader ? (
              <View style={styles.headerRow}>
                <Text style={[styles.title, { color: tokens.textPrimary }]}>
                  {title}
                </Text>
                <Pressable
                  accessibilityLabel="关闭"
                  onPress={onClose}
                  style={[styles.closeButton, { backgroundColor: tokens.tabBarActiveBg }]}
                >
                  <Text style={[styles.closeGlyph, { color: tokens.textAccent }]}>
                    ✕
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>
          <View style={styles.contentSlot}>
            {children ?? (
              <Text style={[styles.placeholder, { color: tokens.textSecondary }]}>
                麦麦对话内容区（由 FE-08 接入）
              </Text>
            )}
          </View>
        </View>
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
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  sheet: {
    borderTopWidth: 1,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingVertical: 14,
  },
  header: { gap: 10 },
  grabber: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    opacity: 0.5,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: { fontSize: 16, fontWeight: '700' },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeGlyph: { fontSize: 14, fontWeight: '700' },
  contentSlot: {
    flex: 1,
    paddingTop: 14,
  },
  placeholder: { fontSize: 13, textAlign: 'center', paddingTop: 32 },
});
