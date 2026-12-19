import { useMemo, useReducer, useRef, useState } from 'react';
import {
  FlatList,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  BackButton,
  GhostButton,
  LocalDemoBanner,
  PrimaryButton,
  Screen,
  SecondaryButton,
} from '../src/components';
import { AgentComposer, type ComposerVoiceResult } from '../src/components/composer';
import { MediaPreviewModal, MessageBubble } from '../src/components/conversation';
import { transcribeAudioUri } from '../src/media/transcribeClient';
import { useAuth, useCouple, usePartnerChat } from '../src/providers';
import {
  buildLocalRelaySuggestions,
  initialMediationState,
  mediationSubtitle,
  reduceMediation,
  type MediationAction,
  type MediationMode,
  type MediationSessionState,
} from '../src/state/mediation';
import { sortMessagesForInvertedList, type ChatMessage } from '../src/state/partnerChat';
import { useThemeTokens } from '../src/theme';

const MAMAI_AVATAR = require('../assets/images/mamai-avatar.png');

function reduceOnlyState(
  state: MediationSessionState,
  action: MediationAction,
): MediationSessionState {
  return reduceMediation(state, action).state;
}

/**
 * Bilateral mediation room `/mediation` (`spec.md` §2.3.8, ADR-0002).
 *
 * - Shares `PartnerChatProvider` with `/conversation` (zero isolated table/stream).
 * - Renders full rich-media `MessageBubble` 1:1 (never degrades to `[附件消息]`).
 * - No turn lock; never exposes partner typing / polishing indicators.
 * - Drafts & 2 gentle rewrites + original stay strictly local until explicit confirm.
 */
export default function MediationScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string; draft?: string; evalId?: string }>();
  const { tier } = useAuth();
  const { couple } = useCouple();
  const { messages, viewerId, partnerName, replaceMessage, sendConfirmedMediationMessage } =
    usePartnerChat();

  const mode: MediationMode = params.mode === 'bilateral' ? 'bilateral' : 'solo';
  const sessionIdRef = useRef(
    params.evalId ? `med-${params.evalId}` : `med-${Date.now().toString(36)}`,
  );

  const [state, dispatch] = useReducer(
    reduceOnlyState,
    undefined,
    () => {
      const initial = initialMediationState(mode, sessionIdRef.current);
      return params.draft
        ? { ...initial, draft: params.draft }
        : initial;
    },
  );
  const [mediaTarget, setMediaTarget] = useState<ChatMessage | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const visibleMessages = useMemo(
    () =>
      sortMessagesForInvertedList(
        messages.filter((m) => !(m.deletedForViewerIds ?? []).includes(viewerId)),
      ),
    [messages, viewerId],
  );
  const messageById = useMemo(
    () => new Map(messages.map((m) => [m.id, m])),
    [messages],
  );

  const requestLocalPolish = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setNotice('先写下或说出你想表达的话。');
      return;
    }
    setNotice(null);
    dispatch({ type: 'SET_DRAFT', text: trimmed });
    dispatch({ type: 'REQUEST_POLISH' });
    // Local rule-based fallback relay until backend `bilateral-relay` connects (INT-M1-02).
    dispatch({ type: 'RELAY_READY', relay: buildLocalRelaySuggestions(trimmed) });
  };

  const handleTranscribeVoice = (voice: ComposerVoiceResult) => {
    setNotice('转文字中…');
    transcribeAudioUri(voice.uri, Math.max(1, Math.round(voice.durationMs / 1000)))
      .then((text) => {
        setNotice(null);
        dispatch({ type: 'SET_DRAFT', text });
      })
      .catch(() => setNotice('转文字暂时不可用，先打字让麦麦帮你整理表达吧。'));
  };

  const handleConfirmSend = () => {
    const transition = reduceMediation(state, { type: 'CONFIRM_SEND' });
    dispatch({ type: 'CONFIRM_SEND' });
    if (transition.sendEffect) {
      sendConfirmedMediationMessage({
        content: transition.sendEffect.content,
        mediationSessionId: transition.sendEffect.mediationSessionId,
      });
      setNotice(
        process.env.EXPO_PUBLIC_API_BASE_URL?.trim()
          ? '已确认发送给对方，回到聊天流继续慢慢聊。'
          : '本机演示：已确认并写入本机演示流，不会同步给对方。',
      );
    }
  };

  if (tier !== 'paired' || !couple) {
    return (
      <Screen safeAreaBottom>
        <View style={styles.gateWrap}>
          <BackButton onPress={() => router.back()} />
          <Text style={[styles.gateTitle, { color: tokens.textPrimary }]}>麦麦温和表达</Text>
          <Text style={[styles.gateSub, { color: tokens.textSecondary }]}>
            {tier === 'guest'
              ? '登录并完成配对后，即可进入双边调解室。'
              : '完成 6 位邀请码配对后，即可与伴侣一起使用温和表达。'}
          </Text>
          <PrimaryButton
            label={tier === 'guest' ? '去登录' : '去配对'}
            onPress={() =>
              router.push(
                (tier === 'guest'
                  ? `/(auth)/login?next=${encodeURIComponent(`/mediation?mode=${mode}`)}`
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
        {/* Top bar */}
        <View style={[styles.header, { borderBottomColor: tokens.l1Border }]}>
          <Image source={MAMAI_AVATAR} style={styles.mamaiAvatar} resizeMode="contain" />
          <View style={styles.headerMeta}>
            <Text style={[styles.headerTitle, { color: tokens.textPrimary }]}>
              麦麦温和表达
            </Text>
            <Text numberOfLines={1} style={[styles.headerSub, { color: tokens.textSecondary }]}>
              {mediationSubtitle(mode)}
            </Text>
          </View>
          <SecondaryButton
            compact
            label="结束双边沟通"
            onPress={() => router.back()}
          />
        </View>

        {/* Fixed confirmation principle bar */}
        <View
          style={[
            styles.bannerBar,
            { backgroundColor: tokens.surfaceL1Bg, borderBottomColor: tokens.l1Border },
          ]}
        >
          <Text style={[styles.bannerText, { color: tokens.textSecondary }]}>
            发送前会由你亲自确认：按麦麦推荐、修改后发送，或坚持原话（本机预览润色，不会暴露整理中状态）
          </Text>
        </View>

        <LocalDemoBanner subject="调解室" style={styles.demoBanner} />

        {notice ? (
          <Text style={[styles.notice, { color: tokens.textAccent }]}>{notice}</Text>
        ) : null}
        {state.error ? (
          <Text style={[styles.notice, { color: tokens.textAccent }]}>{state.error}</Text>
        ) : null}

        {/* Live shared partner chat stream (1:1 MessageBubble parity, ADR-0002) */}
        <FlatList
          inverted
          data={visibleMessages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => (
            <MessageBubble
              message={item}
              viewerId={viewerId}
              partnerName={partnerName}
              quotedMessage={item.replyToId ? (messageById.get(item.replyToId) ?? null) : null}
              onPressMedia={setMediaTarget}
              onPressCapsule={() =>
                setNotice('情感胶囊拆封在胶囊页完成，拆封前内容保持封存。')
              }
              onRequestTranscript={(message) => {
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
              }}
            />
          )}
        />

        {/* Private local selection panel (opaque overlay, never sent until explicit confirm) */}
        {state.phase === 'choosing' && state.options ? (
          <View
            style={[
              styles.choicePanel,
              {
                backgroundColor: tokens.overlayOpaqueBg,
                borderTopColor: tokens.textAccent,
              },
            ]}
          >
            <View style={styles.choiceHeader}>
              <Text style={[styles.choiceTitle, { color: tokens.textPrimary }]}>
                私密选单 · 发送前仅你可见
              </Text>
              <GhostButton
                compact
                label="取消返回"
                color={tokens.textSecondary}
                onPress={() => dispatch({ type: 'CANCEL_CHOICE' })}
              />
            </View>
            <ScrollView style={styles.choiceScroll} contentContainerStyle={styles.choiceScrollInner}>
              {state.options.map((opt) => {
                const selected = state.selectedOptionId === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => dispatch({ type: 'SELECT_OPTION', optionId: opt.id })}
                    style={[
                      styles.optionCard,
                      {
                        borderColor: selected ? tokens.textAccent : tokens.l1Border,
                        backgroundColor: selected ? tokens.tabBarActiveBg : tokens.surfaceL1Bg,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.optionLabel,
                        { color: selected ? tokens.textAccent : tokens.textSecondary },
                      ]}
                    >
                      {opt.label}
                    </Text>
                    <TextInput
                      value={opt.text}
                      onFocus={() => dispatch({ type: 'SELECT_OPTION', optionId: opt.id })}
                      onChangeText={(text) =>
                        dispatch({ type: 'UPDATE_OPTION_TEXT', optionId: opt.id, text })
                      }
                      multiline
                      style={[styles.optionInput, { color: tokens.textPrimary }]}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
            <PrimaryButton
              label={`确认发送给 ${partnerName}`}
              onPress={handleConfirmSend}
            />
          </View>
        ) : (
          <AgentComposer
            value={state.draft}
            onChangeText={(text) => dispatch({ type: 'SET_DRAFT', text })}
            onSendText={requestLocalPolish}
            onTranscribeVoice={handleTranscribeVoice}
            placeholder="写下想说的话，点发送「请麦麦整理」…"
          />
        )}
      </View>

      <MediaPreviewModal message={mediaTarget} onClose={() => setMediaTarget(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  mamaiAvatar: { width: 38, height: 38 },
  headerMeta: { flex: 1, gap: 1 },
  headerTitle: { fontSize: 15, fontWeight: '700' },
  headerSub: { fontSize: 11 },
  bannerBar: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bannerText: { fontSize: 11, lineHeight: 16, textAlign: 'center' },
  demoBanner: { marginHorizontal: 14, marginTop: 8 },
  notice: {
    fontSize: 12,
    textAlign: 'center',
    paddingTop: 6,
    paddingHorizontal: 16,
  },
  listContent: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  choicePanel: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
    maxHeight: 330,
  },
  choiceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  choiceTitle: { fontSize: 13, fontWeight: '700' },
  choiceScroll: { maxHeight: 210 },
  choiceScrollInner: { gap: 8 },
  optionCard: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 4,
  },
  optionLabel: { fontSize: 11, fontWeight: '700' },
  optionInput: {
    fontSize: 13,
    lineHeight: 19,
    padding: 0,
    minHeight: 24,
  },
  gateWrap: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    gap: 12,
  },
  gateTitle: { fontSize: 22, fontWeight: '700' },
  gateSub: { fontSize: 14, lineHeight: 20 },
});
