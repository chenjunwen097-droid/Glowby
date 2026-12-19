import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { VideoView, useVideoPlayer } from 'expo-video';
import type { ChatMessage } from '../../state/partnerChat';
import { useThemeTokens } from '../../theme';

export interface MediaPreviewModalProps {
  message: ChatMessage | null;
  onClose: () => void;
}

function VideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = false;
    instance.play();
  });
  return (
    <VideoView
      player={player}
      style={styles.video}
      contentFit="contain"
      nativeControls
    />
  );
}

/** Fullscreen image/video preview for rich-media bubbles. */
export function MediaPreviewModal({ message, onClose }: MediaPreviewModalProps) {
  const tokens = useThemeTokens();
  const isVideo = message?.messageType === 'video';

  return (
    <Modal
      visible={message !== null}
      transparent={false}
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <View style={styles.headerRow}>
          <Text style={styles.headerText}>{isVideo ? '视频' : '图片'}</Text>
          <Pressable
            accessibilityLabel="关闭预览"
            onPress={onClose}
            style={styles.closeButton}
          >
            <Text style={styles.closeGlyph}>✕</Text>
          </Pressable>
        </View>
        {message?.mediaUrl && isVideo ? (
          <VideoPreview uri={message.mediaUrl} />
        ) : message?.mediaUrl ? (
          <Image
            source={{ uri: message.mediaUrl }}
            style={styles.image}
            resizeMode="contain"
          />
        ) : (
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyGlyph}>{isVideo ? '▶' : '🖼'}</Text>
            <Text style={[styles.emptyText, { color: tokens.textSecondary }]}>
              本机演示消息没有真实媒体文件，接入后端后在此全屏
              {isVideo ? '播放' : '预览'}。
            </Text>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
    paddingTop: 48,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  headerText: { color: '#FFF9EE', fontSize: 16, fontWeight: '700' },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,249,238,0.16)',
  },
  closeGlyph: { color: '#FFF9EE', fontSize: 15, fontWeight: '700' },
  image: { flex: 1, width: '100%' },
  video: { flex: 1, width: '100%' },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 32,
  },
  emptyGlyph: { fontSize: 44, color: '#FFF9EE' },
  emptyText: { fontSize: 13, lineHeight: 20, textAlign: 'center' },
});
