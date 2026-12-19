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
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { LocalDemoBanner, Screen } from '../src/components';
import { AgentComposer, type ComposerVoiceResult } from '../src/components/composer';
import { MediaPreviewModal, MessageBubble } from '../src/components/conversation';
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
  const { messages, viewerId, partnerName, sendConfirmedMediationMessage } = usePartnerChat();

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

  const handleTranscribeVoice = (_voice: ComposerVoiceResult) => {
    // No STT backend wired yet; never fabricate a transcript.
    setNotice('语音转文字服务尚未接入，先打字让麦麦帮你整理表达吧。');
  };

  const handleConfirmSend = () => {
    const transition = reduceMediation(state, { type: 'CONFIRM_SEND' });
    dispatch({ type: 'CONFIRM_SEND' });
    if (transition.sendEffect) {
      sendConfirmedMediationMessage({
        content: transition.sendEffect.content,
        mediationSessionId: transition.sendEffect.mediationSessionId,
      });
      setNotice('本机演示：已确认并写入本机演示流，不会同步给对方。');
    }
  };

  if (tier !== 'paired' || !couple) {
    return (
      <Screen safeAreaBottom>
        <View style={styles.gateWrap}>
          <Pressable
            accessibilityLabel="返回"
            onPress={() => router.back()}
            style={styles.backRow}
          >
            <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
          </Pressable>
          <Text style={[styles.gateTitle, { color: tokens.textPrimary }]}>麦麦温和表达</Text>
          <Text style={[styles.gateSub, { color: tokens.textSecondary }]}>
            {tier === 'guest'
              ? '登录并完成配对后，即可进入双边调解室。'
              : '完成 6 位邀请码配对后，即可与伴侣一起使用温和表达。'}
          </Text>
          <Pressable
            onPress={() =>
              router.push(
                (tier === 'guest'
                  ? `/(auth)/login?next=${encodeURIComponent(`/mediation?mode=${mode}`)}`
                  : '/pairing') as never,
              )
            }
            style={[styles.gateBtn, { backgroundColor: tokens.tabBarActiveBg }]}
          >
            <Text style={[styles.gateBtnText, { color: tokens.textAccent }]}>
              {tier === 'guest' ? '去登录' : '去配对'}
            </Text>
          </Pressable>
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
          <Pressable
            accessibilityLabel="结束双边沟通"
            onPress={() => router.back()}
            style={[styles.exitPill, { borderColor: tokens.l1Border }]}
          >
            <Text style={[styles.exitPillText, { color: tokens.textAccent }]}>结束双边沟通</Text>
          </Pressable>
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
              onRequestTranscript={() => setNotice('语音转文字服务尚未接入。')}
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
              <Pressable onPress={() => dispatch({ type: 'CANCEL_CHOICE' })} hitSlop={8}>
                <Text style={[styles.cancelLink, { color: tokens.textSecondary }]}>取消返回</Text>
              </Pressable>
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
            <Pressable
              accessibilityLabel={`确认发送给 ${partnerName}`}
              onPress={handleConfirmSend}
              style={styles.confirmBtnWrap}
            >
              <LinearGradient
                colors={tokens.ctaGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.confirmBtn}
              >
                <Text style={styles.confirmBtnText}>确认发送给 {partnerName}</Text>
              </LinearGradient>
            </Pressable>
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
  exitPill: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  exitPillText: { fontSize: 11, fontWeight: '700' },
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
  cancelLink: { fontSize: 12, fontWeight: '600' },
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
  confirmBtnWrap: {
    height: 44,
    borderRadius: 22,
    overflow: 'hidden',
  },
  confirmBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnText: {
    color: '#260F00',
    fontSize: 14,
    fontWeight: '700',
  },
  gateWrap: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    gap: 12,
  },
  backRow: { position: 'absolute', top: 16, left: 20 },
  backText: { fontSize: 18, fontWeight: '700' },
  gateTitle: { fontSize: 22, fontWeight: '700' },
  gateSub: { fontSize: 14, lineHeight: 20 },
  gateBtn: {
    alignSelf: 'flex-start',
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginTop: 6,
  },
  gateBtnText: { fontSize: 14, fontWeight: '700' },
});
