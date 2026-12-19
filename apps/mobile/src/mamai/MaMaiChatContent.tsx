import { useCallback, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { AgentComposer, type ComposerVoiceResult } from '../components/composer';
import { useAuth } from '../providers/AuthProvider';
import { useThemeMode, useThemeTokens } from '../theme';
import { createSecureTokenStorage } from '../transport/secureTokenStorage';
import { MaMaiStructuredBlocks } from './MaMaiStructuredBlocks';
import {
  DEMO_PREVIEW_MESSAGES,
  decideMaMaiAction,
  pickIcebreakers,
} from './mamaiAccess';
import {
  createFetchMaMaiTransports,
  createMaMaiClient,
  type MaMaiClient,
} from './mamaiClient';
import {
  appendAssistantDelta,
  appendUserMessage,
  clearStreamingAssistant,
  finalizeAssistantMessage,
  initialMaMaiConversation,
  startNewTopic,
  type MaMaiConversationItem,
  type MaMaiConversationState,
} from './mamaiConversation';
import { mamaiSheetStyleContract } from './mamaiSheet';

const MAMAI_AVATAR = require('../../assets/images/mamai-avatar.png');

export interface MaMaiChatContentProps {
  /** `page` = /mamai full page; `sheet` = content for the FE-07 host drawer shell. */
  variant?: 'page' | 'sheet';
  onClose?: () => void;
  onOpenPreferences?: () => void;
  /** Injectable client for tests / host wiring; defaults to fetch transports. */
  client?: MaMaiClient;
  /**
   * 2-zone voice-to-text hook. TODO(联调): STT endpoint is not in the FE-02
   * contract yet; without this prop the recording is acknowledged honestly
   * instead of pretending a transcript exists.
   */
  transcribeVoice?: (voice: ComposerVoiceResult) => Promise<string>;
  /** Prefilled draft, e.g. from long-press「跟麦麦聊这句」in partner chat. */
  initialDraft?: string;
}

function createDefaultClient(): MaMaiClient {
  const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';
  const tokenStorage = createSecureTokenStorage();
  return createMaMaiClient(
    createFetchMaMaiTransports({
      baseUrl,
      getAccessToken: async () => (await tokenStorage.getTokens())?.accessToken ?? null,
    }),
  );
}

/**
 * Self-contained MaMai private-chat content (spec.md §2.3.9), shared by the
 * /mamai page and the MaMaiSheet drawer content slot. The drawer host shell
 * itself belongs to FE-07; in `sheet` variant this content mounts at the
 * 85%–90% explicit height with an opaque background (no ghosting).
 *
 * Safety Events stay inside this session only: a safety card is rendered
 * here and never notifies the partner, writes memory, or opens the conflict
 * overlay (ADR-0003). Keyboard handling is delegated to AgentComposer
 * (resize + keyboard-controller; no KeyboardAvoidingView / manual padding).
 */
export function MaMaiChatContent({
  variant = 'page',
  onClose,
  onOpenPreferences,
  client: injectedClient,
  transcribeVoice,
  initialDraft = '',
}: MaMaiChatContentProps) {
  const tokens = useThemeTokens();
  const mode = useThemeMode();
  const { height: screenHeight } = useWindowDimensions();
  const { tier, requestAccess } = useAuth();

  const defaultClientRef = useRef<MaMaiClient | null>(null);
  if (!injectedClient && !defaultClientRef.current) {
    defaultClientRef.current = createDefaultClient();
  }
  const client = injectedClient ?? (defaultClientRef.current as MaMaiClient);

  const [conversation, setConversation] = useState<MaMaiConversationState>(initialMaMaiConversation);
  const conversationRef = useRef(conversation);
  conversationRef.current = conversation;
  const [draft, setDraft] = useState(initialDraft);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const topicGenRef = useRef(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [icebreakerGroup, setIcebreakerGroup] = useState(0);
  const icebreakers = useMemo(() => pickIcebreakers(icebreakerGroup), [icebreakerGroup]);

  const isGuest = tier === 'guest';

  const gateIfGuest = useCallback(
    (action: 'send' | 'voice_transcribe' | 'open_preferences'): boolean => {
      const decision = decideMaMaiAction(tier, action);
      if (decision.kind === 'login_gate') {
        // Unified graceful interception card (global AccessGateModal).
        requestAccess(action === 'open_preferences' ? 'mamai_preferences' : 'mamai_chat', '/mamai');
        return true;
      }
      return false;
    },
    [requestAccess, tier],
  );

  const sendText = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || sendingRef.current) {
        return;
      }
      if (gateIfGuest('send')) {
        return;
      }
      const gen = topicGenRef.current;
      sendingRef.current = true;
      setNotice(null);
      setDraft('');
      setSending(true);
      setConversation((prev) => appendUserMessage(prev, text));
      try {
        const result = await client.sendMessage({
          text,
          conversationId: conversationRef.current.conversationId,
          onEvent: (event) => {
            if (gen !== topicGenRef.current) return;
            if (event.type === 'delta') {
              setConversation((prev) => appendAssistantDelta(prev, event.text));
            }
          },
        });
        if (gen !== topicGenRef.current) return;
        setConversation((prev) =>
          finalizeAssistantMessage(prev, {
            text: result.text,
            structuredBlocks: result.structuredBlocks,
            safetyCard: result.safetyCard,
            conversationId: result.conversationId,
          }),
        );
      } catch {
        if (gen !== topicGenRef.current) return;
        setConversation((prev) => clearStreamingAssistant(prev));
        setDraft(text);
        setNotice('麦麦暂时没接上，检查网络后再发一次吧。');
      } finally {
        if (gen === topicGenRef.current) {
          sendingRef.current = false;
          setSending(false);
        }
      }
    },
    [client, gateIfGuest],
  );

  const handleTranscribeVoice = useCallback(
    async (voice: ComposerVoiceResult) => {
      if (gateIfGuest('voice_transcribe')) {
        return;
      }
      if (!transcribeVoice) {
        setNotice('语音转文字将在联调后开通，先打字和麦麦聊吧。');
        return;
      }
      try {
        const transcript = await transcribeVoice(voice);
        if (transcript.trim()) {
          await sendText(transcript);
        }
      } catch {
        setNotice('这段语音没转成文字，再试一次吧。');
      }
    },
    [gateIfGuest, sendText, transcribeVoice],
  );

  const handleNewTopic = useCallback(() => {
    topicGenRef.current += 1;
    sendingRef.current = false;
    setSending(false);
    setNotice(null);
    setConversation((prev) => startNewTopic(prev));
    setIcebreakerGroup(0);
  }, []);

  const handleOpenPreferences = useCallback(() => {
    if (gateIfGuest('open_preferences')) {
      return;
    }
    onOpenPreferences?.();
  }, [gateIfGuest, onOpenPreferences]);

  const renderItem = useCallback(
    ({ item }: { item: MaMaiConversationItem }) => {
      if (item.kind === 'divider') {
        return (
          <View style={styles.dividerRow}>
            <View style={[styles.dividerLine, { backgroundColor: tokens.l1Border }]} />
            <Text style={[styles.dividerLabel, { color: tokens.textSecondary }]}>{item.label}</Text>
            <View style={[styles.dividerLine, { backgroundColor: tokens.l1Border }]} />
          </View>
        );
      }
      if (item.kind === 'user') {
        return (
          <View style={[styles.bubble, styles.userBubble, { backgroundColor: tokens.tabBarActiveBg }]}>
            <Text style={[styles.bubbleText, { color: tokens.textPrimary }]}>{item.text}</Text>
          </View>
        );
      }
      return (
        <View style={styles.assistantWrap}>
          <Image source={MAMAI_AVATAR} style={styles.bubbleAvatar} resizeMode="contain" />
          <View style={[styles.bubble, styles.assistantBubble, { backgroundColor: tokens.surfaceL1Bg }]}>
            <Text style={[styles.bubbleText, { color: tokens.textPrimary }]}>
              {item.text || (item.streaming ? '麦麦正在想…' : '')}
            </Text>
            <MaMaiStructuredBlocks
              blocks={item.structuredBlocks}
              onDraftSelect={setDraft}
              onIcebergSelect={(label) => void sendText(label)}
            />
            {item.safetyCard ? (
              <View style={[styles.safetyCard, { borderColor: tokens.textAccent }]}>
                <Text style={[styles.safetyTitle, { color: tokens.textPrimary }]}>
                  先照顾好你自己
                </Text>
                <Text style={[styles.safetyText, { color: tokens.textSecondary }]}>
                  如果你正很难受，可以拨打希望24热线 400-161-9995，和真人聊聊。这张卡只会出现在这里，不会通知任何人。
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      );
    },
    [sendText, tokens],
  );

  const sheetContract = variant === 'sheet' ? mamaiSheetStyleContract(screenHeight, mode) : null;

  return (
    <View
      style={[
        styles.root,
        sheetContract
          ? {
              height: sheetContract.height,
              backgroundColor: sheetContract.backgroundColor,
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
            }
          : styles.pageRoot,
      ]}
    >
      <View style={styles.header}>
        <Pressable onPress={onClose} hitSlop={8} style={styles.closeBtn}>
          <Text style={[styles.closeText, { color: tokens.textSecondary }]}>
            {variant === 'sheet' ? '收起' : '‹'}
          </Text>
        </Pressable>
        <View style={styles.avatarWrap}>
          <Image source={MAMAI_AVATAR} style={styles.headerAvatar} resizeMode="contain" />
          <View style={styles.onlineDot} />
        </View>
        <View style={styles.headerTitles}>
          <Text style={[styles.headerTitle, { color: tokens.textPrimary }]}>麦麦</Text>
          <Text style={[styles.headerSub, { color: tokens.textSecondary }]}>你的私密关系助手</Text>
        </View>
        <Pressable
          onPress={handleNewTopic}
          style={[styles.pillBtn, { borderColor: tokens.l1Border }]}
        >
          <Text style={[styles.pillText, { color: tokens.textAccent }]}>新话题</Text>
        </Pressable>
        <Pressable
          onPress={handleOpenPreferences}
          style={[styles.pillBtn, { borderColor: tokens.l1Border }]}
        >
          <Text style={[styles.pillText, { color: tokens.textAccent }]}>守护与偏好</Text>
        </Pressable>
      </View>

      <FlatList
        style={styles.list}
        data={conversation.items}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          isGuest ? (
            <View style={styles.demoWrap}>
              <Text style={[styles.demoLabel, { color: tokens.textAccent }]}>
                演示预览 · 登录后开启真实对话
              </Text>
              {DEMO_PREVIEW_MESSAGES.map((message, index) => (
                <View
                  key={index}
                  style={[
                    styles.bubble,
                    message.role === 'user' ? styles.userBubble : styles.assistantBubble,
                    {
                      backgroundColor:
                        message.role === 'user' ? tokens.tabBarActiveBg : tokens.surfaceL1Bg,
                    },
                  ]}
                >
                  <Text style={[styles.bubbleText, { color: tokens.textPrimary }]}>
                    {message.text}
                  </Text>
                </View>
              ))}
            </View>
          ) : undefined
        }
        ListFooterComponent={
          conversation.showIcebreakers ? (
            <View style={styles.icebreakerWrap}>
              {icebreakers.prompts.map((prompt) => (
                <Pressable
                  key={prompt}
                  disabled={sending}
                  onPress={() => void sendText(prompt)}
                  style={[styles.icebreaker, { borderColor: tokens.l1Border }]}
                >
                  <Text style={[styles.icebreakerText, { color: tokens.textPrimary }]}>
                    {prompt}
                  </Text>
                </Pressable>
              ))}
              <Pressable
                onPress={() => setIcebreakerGroup(icebreakers.nextGroupIndex)}
                hitSlop={8}
                style={styles.refreshBtn}
              >
                <Text style={[styles.refreshText, { color: tokens.textAccent }]}>换一组</Text>
              </Pressable>
            </View>
          ) : undefined
        }
      />

      {notice ? (
        <Text style={[styles.notice, { color: tokens.textAccent }]}>{notice}</Text>
      ) : null}

      <AgentComposer
        value={draft}
        onChangeText={setDraft}
        onSendText={(text) => void sendText(text)}
        onTranscribeVoice={(voice) => void handleTranscribeVoice(voice)}
        placeholder="和麦麦说点心里话…"
        disabled={sending}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { overflow: 'hidden' },
  pageRoot: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  closeBtn: { minWidth: 28, alignItems: 'center' },
  closeText: { fontSize: 16, fontWeight: '600' },
  avatarWrap: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  headerAvatar: { width: 36, height: 36 },
  onlineDot: {
    position: 'absolute',
    right: 1,
    bottom: 1,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#6FCB9A',
  },
  headerTitles: { flex: 1, gap: 1 },
  headerTitle: { fontSize: 15, fontWeight: '700' },
  headerSub: { fontSize: 11 },
  pillBtn: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  pillText: { fontSize: 12, fontWeight: '600' },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 16, paddingBottom: 16, gap: 10 },
  demoWrap: { gap: 10, marginBottom: 6 },
  demoLabel: { fontSize: 12, fontWeight: '600', textAlign: 'center' },
  bubble: { maxWidth: '82%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  userBubble: { alignSelf: 'flex-end' },
  assistantBubble: { alignSelf: 'flex-start' },
  bubbleText: { fontSize: 14, lineHeight: 20 },
  assistantWrap: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  bubbleAvatar: { width: 28, height: 28, marginTop: 2 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth },
  dividerLabel: { fontSize: 11 },
  icebreakerWrap: { gap: 8, marginTop: 6 },
  icebreaker: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 11 },
  icebreakerText: { fontSize: 13 },
  refreshBtn: { alignSelf: 'center', paddingVertical: 4 },
  refreshText: { fontSize: 12, fontWeight: '600' },
  safetyCard: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 6, marginTop: 10 },
  safetyTitle: { fontSize: 14, fontWeight: '700' },
  safetyText: { fontSize: 12, lineHeight: 17 },
  notice: { fontSize: 12, textAlign: 'center', paddingVertical: 6, paddingHorizontal: 16 },
});
