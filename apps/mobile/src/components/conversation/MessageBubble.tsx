import { useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  formatFileSize,
  formatMessageTime,
  isCapsuleDeliveredAt,
  maskMessageForViewer,
  quotePreviewFor,
  shouldTriggerQuoteReply,
  type ChatMessage,
} from '../../state/partnerChat';
import { useThemeTokens } from '../../theme';
import { CapsuleAudioPlayer } from '../CapsuleAudioPlayer';
import type { MessageAnchorRect } from './messageMenuLayout';

export interface MessageBubbleProps {
  message: ChatMessage;
  viewerId: string;
  /** Quoted message for reply rendering; masked again inside. */
  quotedMessage?: ChatMessage | null;
  partnerName?: string;
  /** Injectable clock for tests/previews; defaults to Date.now(). */
  nowMs?: number;
  onLongPress?: (message: ChatMessage, anchor?: MessageAnchorRect) => void;
  /** Left-swipe quote reply. */
  onQuoteReply?: (message: ChatMessage) => void;
  /** Image/video tap: host shows the fullscreen preview. */
  onPressMedia?: (message: ChatMessage) => void;
  onPressCapsule?: (message: ChatMessage) => void;
  onPressInvite?: (message: ChatMessage) => void;
  /** Voice STT is on demand: host may fetch a transcript when missing. */
  onRequestTranscript?: (message: ChatMessage) => void;
}

/**
 * Reusable rich-media bubble renderer for the partner chat stream.
 *
 * FE-09 (bilateral mediation room) must render this exact component 1:1 —
 * never degrade to an `[附件消息]` placeholder (ADR-0002). Masking is
 * applied here, not only by callers, so a sealed/undelivered capsule or a
 * recalled message cannot leak through any host. No typing/polishing
 * indicator, vocal emotion tag or numeric relationship score is rendered.
 */
export function MessageBubble({
  message,
  viewerId,
  quotedMessage,
  partnerName = '伴侣',
  nowMs,
  onLongPress,
  onQuoteReply,
  onPressMedia,
  onPressCapsule,
  onPressInvite,
  onRequestTranscript,
}: MessageBubbleProps) {
  const tokens = useThemeTokens();
  const now = nowMs ?? Date.now();
  const masked = maskMessageForViewer(message, viewerId, now);
  const isOwn = message.senderId === viewerId;
  const [translateX, setTranslateX] = useState(0);
  const [transcriptShown, setTranscriptShown] = useState(false);
  const bubbleRef = useRef<{
    measureInWindow?: (
      cb: (x: number, y: number, width: number, height: number) => void,
    ) => void;
  } | null>(null);

  const swipeGesture = Gesture.Pan()
    .activeOffsetX([-24, 24])
    .failOffsetY([-16, 16])
    .runOnJS(true)
    .onUpdate((event) => {
      setTranslateX(Math.max(-72, Math.min(0, event.translationX)));
    })
    .onEnd((event) => {
      if (shouldTriggerQuoteReply(event.translationX)) {
        onQuoteReply?.(message);
      }
    })
    .onFinalize(() => {
      setTranslateX(0);
    });

  if (masked.recalledAt) {
    return (
      <View style={styles.recalledRow}>
        <Text style={[styles.recalledText, { color: tokens.textSecondary }]}>
          {isOwn ? '你撤回了一条消息' : `${partnerName}撤回了一条消息`}
        </Text>
      </View>
    );
  }

  const bubbleBg = isOwn ? tokens.tabBarActiveBg : tokens.surfaceL1Bg;
  const alignStyle = isOwn ? styles.rowOwn : styles.rowPartner;

  const renderBody = () => {
    switch (masked.messageType) {
      case 'text':
        return (
          <Text style={[styles.bodyText, { color: tokens.textPrimary }]}>
            {masked.content ?? ''}
          </Text>
        );
      case 'sticker':
        return <Text style={styles.stickerGlyph}>{masked.content ?? '🥰'}</Text>;
      case 'voice': {
        const duration = masked.voiceDurationSec;
        return (
          <View style={styles.voiceWrap}>
            {masked.mediaUrl ? (
              <CapsuleAudioPlayer
                uri={masked.mediaUrl}
                durationSec={duration}
                label="原声"
              />
            ) : (
              <Text style={[styles.bodyText, { color: tokens.textPrimary }]}>
                🎤 语音{duration ? ` ${Math.round(duration)}″` : ''}
              </Text>
            )}
            <Pressable
              accessibilityLabel={transcriptShown ? '收起转文字' : '转文字'}
              onPress={() => {
                if (!transcriptShown && !masked.transcript) {
                  onRequestTranscript?.(message);
                }
                setTranscriptShown((shown) => !shown);
              }}
              style={[styles.smallButton, { borderColor: tokens.l1Border }]}
            >
              <Text style={[styles.smallButtonText, { color: tokens.textAccent }]}>
                {transcriptShown ? '收起转文字' : '转文字'}
              </Text>
            </Pressable>
            {transcriptShown ? (
              <Text style={[styles.transcriptText, { color: tokens.textSecondary }]}>
                {masked.transcript ?? '暂无转写，稍后再试。'}
              </Text>
            ) : null}
          </View>
        );
      }
      case 'image':
        return (
          <Pressable
            accessibilityLabel="查看图片"
            onPress={() => onPressMedia?.(message)}
          >
            {masked.mediaUrl ? (
              <Image
                source={{ uri: masked.mediaUrl }}
                style={styles.mediaThumb}
                resizeMode="cover"
              />
            ) : (
              <View
                style={[
                  styles.mediaPlaceholder,
                  { backgroundColor: tokens.surfaceL1Bg, borderColor: tokens.l1Border },
                ]}
              >
                <Text style={styles.mediaGlyph}>🖼</Text>
                <Text style={[styles.mediaLabel, { color: tokens.textSecondary }]}>
                  图片 · 点按全屏预览
                </Text>
              </View>
            )}
          </Pressable>
        );
      case 'video':
        return (
          <Pressable
            accessibilityLabel="播放视频"
            onPress={() => onPressMedia?.(message)}
          >
            <View
              style={[
                styles.mediaPlaceholder,
                { backgroundColor: tokens.surfaceL1Bg, borderColor: tokens.l1Border },
              ]}
            >
              <Text style={styles.mediaGlyph}>▶</Text>
              <Text style={[styles.mediaLabel, { color: tokens.textSecondary }]}>
                视频 · 点按全屏播放
              </Text>
            </View>
          </Pressable>
        );
      case 'file': {
        const size = formatFileSize(masked.fileSizeBytes);
        return (
          <View style={styles.fileRow}>
            <Text style={styles.fileGlyph}>📁</Text>
            <View style={styles.fileMeta}>
              <Text
                numberOfLines={1}
                style={[styles.fileName, { color: tokens.textPrimary }]}
              >
                {masked.fileName ?? '文件'}
              </Text>
              {size ? (
                <Text style={[styles.fileSize, { color: tokens.textSecondary }]}>
                  {size}
                </Text>
              ) : null}
            </View>
          </View>
        );
      }
      case 'capsule': {
        const delivered = isCapsuleDeliveredAt(masked.capsule, now);
        const opened = Boolean(masked.capsule?.capsuleOpenedAt) && delivered;
        if (!opened) {
          // Sealed / undelivered: no body, no audio, no transcript (masked).
          return (
            <Pressable
              accessibilityLabel="情感胶囊"
              onPress={() => onPressCapsule?.(message)}
              style={styles.capsuleWrap}
            >
              <Text style={[styles.capsuleTitle, { color: tokens.textAccent }]}>
                💌 情感胶囊
              </Text>
              <Text style={[styles.capsuleSub, { color: tokens.textSecondary }]}>
                {!delivered
                  ? '定时寄出中，送达前内容保持封存'
                  : isOwn
                    ? '已送达，等待 TA 亲手拆封'
                    : '未拆封，点按拆封后才可见内容'}
              </Text>
              {masked.capsule?.hasVoice ? (
                <Text style={[styles.capsuleSub, { color: tokens.textSecondary }]}>
                  含一段封存的原声
                </Text>
              ) : null}
            </Pressable>
          );
        }
        return (
          <View style={styles.capsuleWrap}>
            <Text style={[styles.capsuleTitle, { color: tokens.textAccent }]}>
              💌 情感胶囊 · 已拆封
            </Text>
            {masked.content ? (
              <Text style={[styles.bodyText, { color: tokens.textPrimary }]}>
                {masked.content}
              </Text>
            ) : null}
            {masked.capsule?.audioUrl ? (
              <CapsuleAudioPlayer uri={masked.capsule.audioUrl} />
            ) : null}
          </View>
        );
      }
      case 'bilateral_invite':
        return (
          <View style={styles.capsuleWrap}>
            <Text style={[styles.capsuleTitle, { color: tokens.textAccent }]}>
              双边温和沟通邀请
            </Text>
            {masked.content ? (
              <Text style={[styles.bodyText, { color: tokens.textPrimary }]}>
                {masked.content}
              </Text>
            ) : null}
            {isOwn ? (
              <Text style={[styles.capsuleSub, { color: tokens.textSecondary }]}>
                已发出邀请，等 TA 一起进入
              </Text>
            ) : (
              <Pressable
                accessibilityLabel="进入双边沟通界面"
                onPress={() => onPressInvite?.(message)}
                style={[styles.inviteButton, { backgroundColor: tokens.tabBarActiveBg }]}
              >
                <Text style={[styles.inviteButtonText, { color: tokens.textAccent }]}>
                  进入双边沟通界面
                </Text>
              </Pressable>
            )}
          </View>
        );
      default:
        return (
          <Text style={[styles.bodyText, { color: tokens.textPrimary }]}>
            {masked.content ?? ''}
          </Text>
        );
    }
  };

  return (
    <GestureDetector gesture={swipeGesture}>
      <View style={[styles.row, alignStyle, { transform: [{ translateX }] }]}>
        <View
          ref={(node) => {
            bubbleRef.current = node as {
              measureInWindow?: (
                cb: (x: number, y: number, width: number, height: number) => void,
              ) => void;
            } | null;
          }}
          collapsable={false}
          style={styles.bubbleMeasure}
        >
          <Pressable
            accessibilityLabel="消息，长按查看操作，左滑引用回复"
            onLongPress={() => {
              if (!onLongPress) return;
              if (bubbleRef.current?.measureInWindow) {
                bubbleRef.current.measureInWindow((x, y, width, height) => {
                  onLongPress(message, { x, y, width, height });
                });
              } else {
                onLongPress(message);
              }
            }}
            delayLongPress={350}
            style={[
              styles.bubble,
              masked.messageType === 'sticker' ? styles.bubbleBare : null,
              masked.messageType === 'sticker'
                ? null
                : { backgroundColor: bubbleBg, borderColor: tokens.l1Border },
            ]}
          >
          {quotedMessage ? (
            <View
              style={[
                styles.quoteBlock,
                { borderLeftColor: tokens.textAccent, backgroundColor: tokens.surfaceL1Bg },
              ]}
            >
              <Text
                numberOfLines={2}
                style={[styles.quoteText, { color: tokens.textSecondary }]}
              >
                {quotePreviewFor(quotedMessage, viewerId, now)}
              </Text>
            </View>
          ) : null}
          {renderBody()}
          <Text style={[styles.metaText, { color: tokens.textSecondary }]}>
            {formatMessageTime(masked.createdAt)}
            {masked.editedAt ? ' · 已编辑' : ''}
            {masked.favoriteAt ? ' · 已收藏' : ''}
            {masked.understandingFeedback
              ? ` · ${masked.understandingFeedback}`
              : ''}
          </Text>
          </Pressable>
        </View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  rowOwn: { justifyContent: 'flex-end' },
  rowPartner: { justifyContent: 'flex-start' },
  bubbleMeasure: {
    maxWidth: '82%',
  },
  bubble: {
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
  },
  bubbleBare: {
    borderWidth: 0,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  bodyText: { fontSize: 15, lineHeight: 22 },
  stickerGlyph: { fontSize: 56, lineHeight: 64 },
  metaText: { fontSize: 11 },
  quoteBlock: {
    borderLeftWidth: 3,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  quoteText: { fontSize: 12, lineHeight: 17 },
  voiceWrap: { gap: 8, minWidth: 180 },
  smallButton: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  smallButtonText: { fontSize: 12, fontWeight: '600' },
  transcriptText: { fontSize: 13, lineHeight: 19 },
  mediaThumb: { width: 220, height: 220, borderRadius: 14 },
  mediaPlaceholder: {
    width: 220,
    height: 160,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  mediaGlyph: { fontSize: 34 },
  mediaLabel: { fontSize: 12 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 180 },
  fileGlyph: { fontSize: 28 },
  fileMeta: { gap: 2, maxWidth: 200 },
  fileName: { fontSize: 14, fontWeight: '600' },
  fileSize: { fontSize: 11 },
  capsuleWrap: { gap: 6, minWidth: 200 },
  capsuleTitle: { fontSize: 15, fontWeight: '700' },
  capsuleSub: { fontSize: 12, lineHeight: 17 },
  inviteButton: {
    alignSelf: 'flex-start',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  inviteButtonText: { fontSize: 13, fontWeight: '700' },
  recalledRow: { alignItems: 'center', paddingVertical: 6 },
  recalledText: { fontSize: 12 },
});
