import { useMemo, useState } from 'react';
import {
  Clipboard,
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { ChevronLeft, X } from 'lucide-react-native';
import { BackButton, IconButton, PrimaryButton, Screen } from '../src/components';
import {
  MessageComposer,
  type ComposerToolAction,
  type ComposerVoiceResult,
} from '../src/components/composer';
import {
  MaMaiSheet,
  MediaPreviewModal,
  MessageActionSheet,
  MessageBubble,
} from '../src/components/conversation';
import type { MessageAnchorRect } from '../src/components/conversation/messageMenuLayout';
import { MaMaiChatContent } from '../src/mamai';
import { transcribeAudioUri } from '../src/media/transcribeClient';
import { useAuth, useCouple, useGlobalRealtime, usePartnerChat } from '../src/providers';
import {
  deleteMessageForMe,
  editMessage,
  formatMessageTime,
  quotePreviewFor,
  recallMessage,
  sortMessagesForInvertedList,
  toggleFavoriteMessage,
  type ChatMessage,
  type MessageAction,
} from '../src/state/partnerChat';
import { useThemeTokens } from '../src/theme';

const MAMAI_AVATAR = require('../assets/images/mamai-avatar.png');

const TIME_SEPARATOR_GAP_MS = 5 * 60 * 1000;

function shouldShowTimeSeparator(currentIso: string, prevIso: string | null): boolean {
  if (!prevIso) return true;
  const curMs = Date.parse(currentIso);
  const prevMs = Date.parse(prevIso);
  if (Number.isNaN(curMs) || Number.isNaN(prevMs)) return false;
  if (curMs - prevMs >= TIME_SEPARATOR_GAP_MS) return true;
  const curDate = new Date(curMs);
  const prevDate = new Date(prevMs);
  return (
    curDate.getFullYear() !== prevDate.getFullYear() ||
    curDate.getMonth() !== prevDate.getMonth() ||
    curDate.getDate() !== prevDate.getDate()
  );
}

let localIdCounter = 0;
function nextLocalId(prefix: string): string {
  localIdCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${localIdCounter.toString(36)}`;
}

/**
 * Partner chat page `/conversation` (`spec.md` §2.3.7).
 *
 * Data source: no partner-chat backend is wired yet, so messages come from
 * the replaceable local demo seed in `src/state/partnerChat.ts` and all
 * mutations are local. Swapping in the real API replaces the seed/mutation
 * layer only — MessageBubble/MaMaiSheet stay as-is for FE-09 reuse.
 * Keyboard handling is delegated to MessageComposer (resize +
 * keyboard-controller); this page adds no KeyboardAvoidingView/padding.
 */
export default function ConversationScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { tier, requestAccess } = useAuth();
  const { couple } = useCouple();
  const { status: realtimeStatus } = useGlobalRealtime();
  const {
    messages,
    viewerId,
    partnerName,
    coupleId,
    lastSyncError,
    appendMessage,
    replaceMessage,
    refreshMessages,
    sendTextMessage,
    sendMediaMessage,
    editMessageLive,
    recallMessageLive,
    favoriteMessageLive,
    sendBilateralInviteMessage,
  } = usePartnerChat();
  const isLive = Boolean(process.env.EXPO_PUBLIC_API_BASE_URL?.trim() && tier === 'paired' && couple);

  const [draft, setDraft] = useState('');
  const [quoteTarget, setQuoteTarget] = useState<ChatMessage | null>(null);
  const [editingTarget, setEditingTarget] = useState<ChatMessage | null>(null);
  const [actionTarget, setActionTarget] = useState<ChatMessage | null>(null);
  const [actionAnchor, setActionAnchor] = useState<MessageAnchorRect | null>(null);
  const [mediaTarget, setMediaTarget] = useState<ChatMessage | null>(null);
  const [maMaiSheetVisible, setMaMaiSheetVisible] = useState(false);
  const [maMaiContext, setMaMaiContext] = useState<string | null>(null);
  const [maMaiAnchorId, setMaMaiAnchorId] = useState<string | null>(null);
  // Remount sheet content per open so initialDraft (long-press context)
  // is applied deterministically on every open, not only first mount.
  const [maMaiSheetSeq, setMaMaiSheetSeq] = useState(0);
  const [mediationSheetVisible, setMediationSheetVisible] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const visibleMessages = useMemo(
    () =>
      sortMessagesForInvertedList(
        messages.filter(
          (m) => !(m.deletedForViewerIds ?? []).includes(viewerId),
        ),
      ),
    [messages, viewerId],
  );
  const messageById = useMemo(
    () => new Map(messages.map((m) => [m.id, m])),
    [messages],
  );

  const baseMessage = (): Omit<ChatMessage, 'id' | 'messageType' | 'content'> => ({
    coupleId,
    senderId: viewerId,
    mediaUrl: null,
    source: 'chat',
    mediationSessionId: null,
    replyToId: quoteTarget?.id ?? null,
    createdAt: new Date().toISOString(),
    editedAt: null,
    recalledAt: null,
    favoriteAt: null,
    capsule: null,
  });

  const handleSendText = (text: string) => {
    if (editingTarget) {
      const edited = editMessage(editingTarget, viewerId, text, Date.now());
      if (!edited) {
        setNotice('已超过 15 分钟编辑时限，这条消息不能再编辑。');
      } else {
        replaceMessage(edited);
        if (isLive && !editingTarget.id.startsWith('local-')) {
          void editMessageLive(editingTarget.id, text).then((ok) => {
            if (!ok) {
              replaceMessage(editingTarget);
              setNotice('编辑同步失败，已恢复原消息，请稍后重试。');
            }
          });
        }
        setNotice(null);
      }
      setEditingTarget(null);
      return;
    }
    const replyToId = quoteTarget?.id ?? null;
    if (isLive) {
      void sendTextMessage({ content: text, replyToId })
        .then((outcome) => {
          if (outcome?.kind === 'support') {
            setNotice('已为你保留在当前私密提示中，未发送给对方。');
          } else {
            setNotice(null);
          }
        })
        .catch(() => {
          setDraft(text);
          setNotice('发送失败，请检查网络后重试。');
        });
      setQuoteTarget(null);
      return;
    }
    appendMessage({
      ...baseMessage(),
      id: nextLocalId('local-text'),
      messageType: 'text',
      content: text,
    });
    setQuoteTarget(null);
    setNotice(null);
  };

  const handleSendVoice = (voice: ComposerVoiceResult) => {
    const durationSec = Math.max(1, Math.round(voice.durationMs / 1000));
    const replyToId = quoteTarget?.id ?? null;
    if (isLive) {
      setNotice('语音发送中…');
      void sendMediaMessage({
        kind: 'voice',
        uri: voice.uri,
        durationSec,
        replyToId,
      }).then((ok) => {
        setNotice(ok ? null : '语音上传或发送失败，请稍后重试。');
      });
      setQuoteTarget(null);
      return;
    }
    appendMessage({
      ...baseMessage(),
      id: nextLocalId('local-voice'),
      messageType: 'voice',
      content: null,
      mediaUrl: voice.uri,
      voiceDurationSec: durationSec,
      transcript: null,
    });
    setQuoteTarget(null);
  };

  const handleTranscribeVoice = (voice: ComposerVoiceResult) => {
    setNotice('转文字中…');
    transcribeAudioUri(voice.uri, Math.max(1, Math.round(voice.durationMs / 1000)))
      .then((text) => {
        setDraft(text);
        setNotice(null);
      })
      .catch(() => setNotice('转文字暂时不可用，这段原声没有被发送。'));
  };

  const handleRequestTranscript = (message: ChatMessage) => {
    if (!message.mediaUrl) {
      setNotice('这条语音的原声还没同步到本机，暂时转不了文字。');
      return;
    }
    setNotice('转文字中…');
    transcribeAudioUri(message.mediaUrl, message.voiceDurationSec ?? 1)
      .then((text) => {
        replaceMessage({ ...message, transcript: text });
        setNotice(null);
      })
      .catch(() => setNotice('转文字暂时不可用，稍后再试。'));
  };

  const pickMedia = async (source: 'album' | 'camera') => {
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setNotice('需要相机权限才能拍照。');
          return;
        }
      }
      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ['images', 'videos'],
              quality: 0.85,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images', 'videos'],
              quality: 0.85,
            });
      const asset = result.canceled ? undefined : result.assets[0];
      if (!asset?.uri) {
        return;
      }
      const kind = asset.type === 'video' ? 'video' : 'image';
      const replyToId = quoteTarget?.id ?? null;
      if (isLive) {
        setNotice(kind === 'video' ? '视频发送中…' : '图片发送中…');
        void sendMediaMessage({
          kind,
          uri: asset.uri,
          filename: asset.fileName ?? undefined,
          durationSec:
            kind === 'video' && typeof asset.duration === 'number'
              ? Math.max(1, Math.min(60, Math.round(asset.duration / 1000)))
              : undefined,
          fileSizeBytes: asset.fileSize ?? null,
          replyToId,
        }).then((ok) => {
          setNotice(ok ? null : '媒体上传或发送失败，请稍后重试。');
        });
        setQuoteTarget(null);
        return;
      }
      appendMessage({
        ...baseMessage(),
        id: nextLocalId('local-media'),
        messageType: kind,
        content: null,
        mediaUrl: asset.uri,
      });
      setQuoteTarget(null);
    } catch {
      setNotice('选择媒体失败，请稍后再试。');
    }
  };

  const pickDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/pdf',
          'text/plain',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ],
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.[0]) {
        return;
      }
      const asset = result.assets[0];
      const maxBytes = 20 * 1024 * 1024;
      if (typeof asset.size === 'number' && asset.size > maxBytes) {
        setNotice('文件超过 20 MB 上限，请压缩后再发送。');
        return;
      }
      const replyToId = quoteTarget?.id ?? null;
      if (isLive) {
        setNotice('文件发送中…');
        void sendMediaMessage({
          kind: 'file',
          uri: asset.uri,
          filename: asset.name,
          fileSizeBytes: asset.size ?? null,
          replyToId,
        }).then((ok) => {
          setNotice(ok ? null : '文件上传或发送失败，请稍后重试。');
        });
        setQuoteTarget(null);
        return;
      }
      appendMessage({
        ...baseMessage(),
        id: nextLocalId('local-file'),
        messageType: 'file',
        content: asset.name,
        mediaUrl: asset.uri,
        fileName: asset.name,
        fileSizeBytes: asset.size ?? null,
      });
      setQuoteTarget(null);
      setNotice(null);
    } catch {
      setNotice('选择文件失败，请稍后再试。');
    }
  };

  const handleToolAction = (action: ComposerToolAction) => {
    if (action === 'album' || action === 'camera') {
      void pickMedia(action);
    } else if (action === 'file') {
      void pickDocument();
    } else if (action === 'mediation') {
      setMediationSheetVisible(true);
    }
  };

  const sendBilateralInvite = () => {
    setMediationSheetVisible(false);
    sendBilateralInviteMessage();
    router.push('/mediation?mode=bilateral' as never);
  };

  const openMaMaiSheet = (context: string | null, anchorId: string | null = null) => {
    const decision = requestAccess('mamai_chat', '/conversation');
    if (decision.outcome !== 'allow' && decision.outcome !== 'sandbox') {
      return;
    }
    setMaMaiContext(context);
    setMaMaiAnchorId(anchorId);
    setMaMaiSheetSeq((seq) => seq + 1);
    setMaMaiSheetVisible(true);
  };

  const handleAction = (action: MessageAction, message: ChatMessage) => {
    setActionTarget(null);
    const now = Date.now();
    switch (action) {
      case 'mamai_chat':
        openMaMaiSheet(
          `跟麦麦聊这句：${quotePreviewFor(message, viewerId, now)}`,
          message.id,
        );
        break;
      case 'response_guidance':
        openMaMaiSheet(
          `回应引导：${quotePreviewFor(message, viewerId, now)}`,
          message.id,
        );
        break;
      case 'reply':
        setEditingTarget(null);
        setQuoteTarget(message);
        break;
      case 'copy':
        if (message.content) {
          Clipboard.setString(message.content);
          setNotice('已复制。');
        }
        break;
      case 'edit':
        setQuoteTarget(null);
        setEditingTarget(message);
        setDraft(message.content ?? '');
        break;
      case 'favorite': {
        const nextFav = toggleFavoriteMessage(message, now);
        const enableFav = !message.favoriteAt;
        replaceMessage(nextFav);
        if (isLive && !message.id.startsWith('local-')) {
          void favoriteMessageLive(message.id, enableFav).then((ok) => {
            if (!ok) {
              replaceMessage(message);
              setNotice('收藏同步失败，请稍后重试。');
            }
          });
        }
        setNotice(message.favoriteAt ? '已取消收藏。' : '已收藏到共同回忆。');
        break;
      }
      case 'recall': {
        const recalled = recallMessage(message, viewerId, now);
        if (recalled) {
          replaceMessage(recalled);
          if (isLive && !message.id.startsWith('local-')) {
            void recallMessageLive(message.id).then((ok) => {
              if (!ok) {
                replaceMessage(message);
                setNotice('撤回同步失败，请稍后重试。');
              }
            });
          }
          setNotice(null);
        } else {
          setNotice(
            message.messageType === 'capsule'
              ? '已投递的情感胶囊不能撤回。'
              : '已超过 2 分钟撤回时限。',
          );
        }
        break;
      }
      case 'delete':
        replaceMessage(deleteMessageForMe(message, viewerId));
        setNotice('已为你删除这条消息，对方不受影响。');
        break;
      case 'understanding_feedback':
        break;
    }
  };

  if (tier !== 'paired' || !couple) {
    return (
      <Screen safeAreaBottom>
        <View style={styles.gateWrap}>
          <BackButton onPress={() => router.back()} />
          <Text style={[styles.gateTitle, { color: tokens.textPrimary }]}>
            伴侣聊天
          </Text>
          <Text style={[styles.gateSub, { color: tokens.textSecondary }]}>
            {tier === 'guest'
              ? '登录并完成配对后，即可与伴侣开启实时聊天。'
              : '完成 6 位邀请码配对后，即可与伴侣实时聊天。'}
          </Text>
          <PrimaryButton
            label={tier === 'guest' ? '去登录' : '去配对'}
            onPress={() =>
              router.push(
                (tier === 'guest'
                  ? '/(auth)/login?next=%2Fconversation'
                  : '/pairing') as never,
              )
            }
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen safeAreaBottom>
      <View style={styles.root}>
        {/* Partner header: stays visible above the MaMaiSheet drawer. */}
        <View
          style={[styles.header, { borderBottomColor: tokens.l1Border }]}
        >
          <IconButton icon={ChevronLeft} label="返回" onPress={() => router.back()} />
          <View style={[styles.avatarBadge, { backgroundColor: tokens.tabBarActiveBg }]}>
            {couple.partnerAvatarUrl ? (
              <Image
                source={{ uri: couple.partnerAvatarUrl }}
                style={styles.avatarImage}
              />
            ) : (
              <Text style={[styles.avatarLetter, { color: tokens.textAccent }]}>
                {(partnerName.trim()[0] ?? 'T').toUpperCase()}
              </Text>
            )}
            {/* Presence dot: realtime presence is not wired yet, so this is
                a neutral marker, not a claim that the partner is online. */}
            <View
              style={[styles.presenceDot, { backgroundColor: tokens.textSecondary }]}
            />
          </View>
          <View style={styles.headerMeta}>
            <Text
              numberOfLines={1}
              style={[styles.headerName, { color: tokens.textPrimary }]}
            >
              {partnerName}
            </Text>
            <Text style={[styles.headerSub, { color: tokens.textSecondary }]}>
              你的伴侣
            </Text>
          </View>
          <Pressable
            accessibilityLabel="打开麦麦"
            onPress={() => openMaMaiSheet(null)}
            style={[styles.mamaiButton, { backgroundColor: tokens.tabBarActiveBg }]}
          >
            <Image source={MAMAI_AVATAR} style={styles.mamaiAvatar} resizeMode="contain" />
          </Pressable>
        </View>

        {isLive ? (
          realtimeStatus !== 'connected' ? (
            <Text style={[styles.demoBanner, { color: tokens.textAccent }]}>
              {realtimeStatus === 'connecting'
                ? '正在连接实时通道…'
                : '实时连接已断开，正在自动重连…'}
            </Text>
          ) : lastSyncError ? (
            <Pressable onPress={() => void refreshMessages()}>
              <Text style={[styles.demoBanner, { color: tokens.textAccent }]}>
                同步失败：{lastSyncError}（点击重试）
              </Text>
            </Pressable>
          ) : null
        ) : (
          <Text style={[styles.demoBanner, { color: tokens.textSecondary }]}>
            本机演示数据源 · 后端接入后替换，消息不会同步给对方
          </Text>
        )}
        {notice ? (
          <Text style={[styles.notice, { color: tokens.textAccent }]}>
            {notice}
          </Text>
        ) : null}

        <FlatList
          inverted
          data={visibleMessages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          renderItem={({ item, index }) => {
            const older = visibleMessages[index + 1] ?? null;
            const showTime = shouldShowTimeSeparator(item.createdAt, older?.createdAt ?? null);
            return (
              <View>
                {showTime ? (
                  <Text style={[styles.timeSeparator, { color: tokens.textSecondary }]}>
                    {formatMessageTime(item.createdAt)}
                  </Text>
                ) : null}
                <MessageBubble
                  message={item}
                  viewerId={viewerId}
                  partnerName={partnerName}
                  quotedMessage={
                    item.replyToId ? (messageById.get(item.replyToId) ?? null) : null
                  }
                  onLongPress={(msg, anchor) => {
                    setActionAnchor(anchor ?? null);
                    setActionTarget(msg);
                  }}
                  onQuoteReply={(message) => {
                    setEditingTarget(null);
                    setQuoteTarget(message);
                  }}
                  onPressMedia={setMediaTarget}
                  onPressCapsule={() =>
                    setNotice('情感胶囊拆封在胶囊页完成，拆封前内容保持封存。')
                  }
                  onPressInvite={() =>
                    router.push('/mediation?mode=bilateral' as never)
                  }
                  onRequestTranscript={handleRequestTranscript}
                />
              </View>
            );
          }}
        />

        {quoteTarget || editingTarget ? (
          <View
            style={[
              styles.quoteBar,
              {
                backgroundColor: tokens.overlayOpaqueBg,
                borderTopColor: tokens.l1Border,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[styles.quoteBarText, { color: tokens.textSecondary }]}
            >
              {editingTarget
                ? `编辑消息：${quotePreviewFor(editingTarget, viewerId, Date.now())}`
                : `引用：${quotePreviewFor(quoteTarget as ChatMessage, viewerId, Date.now())}`}
            </Text>
            <IconButton
              icon={X}
              label="取消引用或编辑"
              size={28}
              onPress={() => {
                setQuoteTarget(null);
                if (editingTarget) {
                  setEditingTarget(null);
                  setDraft('');
                }
              }}
            />
          </View>
        ) : null}

        <MessageComposer
          value={draft}
          onChangeText={setDraft}
          onSendText={handleSendText}
          onSendVoice={handleSendVoice}
          onTranscribeVoice={handleTranscribeVoice}
          onToolAction={handleToolAction}
          placeholder={editingTarget ? '编辑这条消息…' : '说点什么…'}
        />
      </View>

      <MaMaiSheet
        visible={maMaiSheetVisible}
        showHeader={false}
        onClose={() => setMaMaiSheetVisible(false)}
      >
        {/* FE-08 content in the FE-07 host slot. The quoted context only
            prefills the private MaMai draft; it is never sent to the
            partner, and Safety cards stay inside this session (ADR-0003). */}
        <MaMaiChatContent
          key={maMaiSheetSeq}
          variant="sheet"
          initialDraft={maMaiContext ?? ''}
          anchorMessageId={maMaiAnchorId}
          onClose={() => setMaMaiSheetVisible(false)}
          onOpenPreferences={() => {
            setMaMaiSheetVisible(false);
            router.push('/profile/mamai-settings' as never);
          }}
        />
      </MaMaiSheet>

      <MessageActionSheet
        message={actionTarget}
        anchor={actionAnchor}
        isOwn={actionTarget?.senderId === viewerId}
        viewerId={viewerId}
        onClose={() => {
          setActionTarget(null);
          setActionAnchor(null);
        }}
        onAction={handleAction}
        onUnderstandingFeedback={(label, message) => {
          replaceMessage({ ...message, understandingFeedback: label });
          setActionTarget(null);
          setActionAnchor(null);
          setNotice('已记录你的理解反馈。');
        }}
      />

      <MediaPreviewModal
        message={mediaTarget}
        onClose={() => setMediaTarget(null)}
      />

      <Modal
        visible={mediationSheetVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setMediationSheetVisible(false)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            accessibilityLabel="关闭双边沟通选项"
            onPress={() => setMediationSheetVisible(false)}
            style={styles.modalBackdrop}
          />
          <View
            style={[
              styles.mediationSheet,
              {
                backgroundColor: tokens.overlayOpaqueBg,
                borderColor: tokens.l1Border,
              },
            ]}
          >
            <Text style={[styles.mediationTitle, { color: tokens.textPrimary }]}>
              双边沟通
            </Text>
            <Pressable
              accessibilityLabel="自己先用"
              onPress={() => {
                setMediationSheetVisible(false);
                router.push('/mediation?mode=solo' as never);
              }}
              style={styles.mediationRow}
            >
              <Text style={[styles.mediationText, { color: tokens.textPrimary }]}>
                自己先用
              </Text>
              <Text style={[styles.mediationSub, { color: tokens.textSecondary }]}>
                不发邀请卡，先在调解视角整理表达
              </Text>
            </Pressable>
            <Pressable
              accessibilityLabel={`邀请 ${partnerName} 一起进入`}
              onPress={sendBilateralInvite}
              style={styles.mediationRow}
            >
              <Text style={[styles.mediationText, { color: tokens.textPrimary }]}>
                邀请 {partnerName} 一起进入
              </Text>
              <Text style={[styles.mediationSub, { color: tokens.textSecondary }]}>
                向主聊天发送一张柔和的邀请卡
              </Text>
            </Pressable>
            <Pressable
              accessibilityLabel="取消"
              onPress={() => setMediationSheetVisible(false)}
              style={styles.mediationRow}
            >
              <Text style={[styles.mediationText, { color: tokens.textSecondary }]}>
                取消
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  timeSeparator: {
    fontSize: 11,
    textAlign: 'center',
    paddingVertical: 8,
    opacity: 0.78,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  avatarBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: { width: 42, height: 42, borderRadius: 21 },
  avatarLetter: { fontSize: 17, fontWeight: '700' },
  presenceDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  headerMeta: { flex: 1, gap: 1 },
  headerName: { fontSize: 16, fontWeight: '700' },
  headerSub: { fontSize: 11 },
  mamaiButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mamaiAvatar: { width: 36, height: 36 },
  demoBanner: {
    fontSize: 11,
    textAlign: 'center',
    paddingTop: 8,
    paddingHorizontal: 16,
  },
  notice: {
    fontSize: 12,
    textAlign: 'center',
    paddingTop: 6,
    paddingHorizontal: 16,
  },
  listContent: { paddingVertical: 12 },
  quoteBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  quoteBarText: { flex: 1, fontSize: 12 },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  mediationSheet: {
    borderTopWidth: 1,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 4,
  },
  mediationTitle: { fontSize: 16, fontWeight: '700', paddingVertical: 8 },
  mediationRow: { paddingVertical: 12, gap: 3 },
  mediationText: { fontSize: 15, fontWeight: '600' },
  mediationSub: { fontSize: 12 },
  gateWrap: { paddingHorizontal: 22, paddingTop: 16, gap: 14 },
  gateTitle: { fontSize: 24, fontWeight: '700' },
  gateSub: { fontSize: 14, lineHeight: 21 },
});
