import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { EMOTION_ASSETS } from '../../src/assets/emotionAssets';
import {
  CapsuleSealSheet,
  CapsuleUnsealSheet,
  GlassSurface,
  LocalDemoBanner,
  Screen,
} from '../../src/components';
import { useAuth, useCapsules } from '../../src/providers';
import {
  canCancelScheduledCapsule,
  formatCapsuleScheduleLabel,
  formatCapsuleTimestamp,
  maskCapsuleForViewer,
  partitionCapsules,
  type CapsuleRecord,
} from '../../src/state/capsule';
import { EMOTION_LABELS } from '../../src/state/statusCard';
import { useThemeTokens } from '../../src/theme';

export default function EmotionCapsuleScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { requestAccess } = useAuth();
  const {
    capsules,
    draft,
    setDraft,
    unsealCapsule,
    archiveCapsule,
    cancelScheduledCapsule,
  } = useCapsules();

  const [activeTab, setActiveTab] = useState<'received' | 'sent'>('received');
  const [ringExpanded, setRingExpanded] = useState(false);
  const [sealSheetOpen, setSealSheetOpen] = useState(false);
  const [selectedCapsuleId, setSelectedCapsuleId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const partitioned = partitionCapsules(capsules);
  const activeList = activeTab === 'received' ? partitioned.receivedActive : partitioned.sentActive;
  const ringList = activeTab === 'received' ? partitioned.receivedRing : partitioned.sentRing;

  const selectedRaw = capsules.find((c) => c.id === selectedCapsuleId) ?? null;
  const selectedMasked = selectedRaw
    ? maskCapsuleForViewer(
        selectedRaw,
        selectedRaw.direction === 'received' ? 'recipient' : 'sender',
      )
    : null;

  const handleOpenSealSheet = () => {
    const decision = requestAccess('capsule_send', '/emotion/capsule');
    if (decision.outcome === 'redirect_login') {
      return;
    }
    setNotice(null);
    setSealSheetOpen(true);
  };

  const renderCard = (raw: CapsuleRecord) => {
    const isReceived = raw.direction === 'received';
    const masked = maskCapsuleForViewer(raw, isReceived ? 'recipient' : 'sender');
    const canCancel = canCancelScheduledCapsule(raw);
    const isScheduledPending = !isReceived && raw.deliveredAt === null && raw.scheduledDeliverAt;

    return (
      <Pressable
        key={raw.id}
        onPress={() => {
          setNotice(null);
          setSelectedCapsuleId(raw.id);
        }}
      >
        <GlassSurface level="L1" contentStyle={styles.card}>
          <View style={styles.cardTop}>
            <View style={styles.cardLeft}>
              {masked.emotion ? (
                <Image source={EMOTION_ASSETS[masked.emotion]} style={styles.emotionIcon} />
              ) : null}
              <View style={styles.cardTitleWrap}>
                <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>
                  {isReceived ? masked.senderLabel : '我寄出的情感胶囊'}
                  {masked.isWelcomeDemo ? ' · 演示' : ''}
                </Text>
                <Text style={[styles.cardMeta, { color: tokens.textSecondary }]}>
                  {masked.emotion ? EMOTION_LABELS[masked.emotion] : '封存信件'}
                  {masked.isLocalSimulated ? ' · 本机模拟' : ''}
                </Text>
              </View>
            </View>

            <View style={[styles.badge, { borderColor: tokens.l1Border }]}>
              <Text style={[styles.badgeText, { color: tokens.textAccent }]}>
                {isScheduledPending && raw.scheduledDeliverAt
                  ? `本机定时 · ${formatCapsuleScheduleLabel(raw.scheduledDeliverAt)}`
                  : isReceived
                    ? masked.isSealed
                      ? '待拆封'
                      : '已拆封'
                    : '本机已寄出'}
              </Text>
            </View>
          </View>

          {isReceived && masked.isSealed ? (
            <Text style={[styles.sealedPreview, { color: tokens.textSecondary }]}>
              已封蜡保护 · 轻点拆封后才可见内容{masked.hasVoice ? '（含原声）' : ''}
            </Text>
          ) : (
            <Text numberOfLines={2} style={[styles.bodyPreview, { color: tokens.textPrimary }]}>
              {masked.content ?? (masked.hasVoice ? '一段封存的原声' : '已封存')}
            </Text>
          )}

          <View style={styles.cardFooter}>
            <Text style={[styles.timeText, { color: tokens.textSecondary }]}>
              {formatCapsuleTimestamp(raw.createdAt)}
            </Text>
            {canCancel ? (
              <Pressable
                onPress={(event) => {
                  event.stopPropagation();
                  const ok = cancelScheduledCapsule(raw.id);
                  if (ok) {
                    setNotice('本机演示：已取消这枚定时胶囊，不会同步给对方');
                  }
                }}
                style={[styles.cancelBtn, { borderColor: '#F28B82' }]}
              >
                <Text style={styles.cancelText}>取消撤回</Text>
              </Pressable>
            ) : !masked.isSealed && raw.capsuleArchivedAt === null ? (
              <Pressable
                onPress={(event) => {
                  event.stopPropagation();
                  archiveCapsule(raw.id);
                  setNotice('本机演示：已收进本机年轮册，不会同步给对方');
                }}
                style={[styles.archiveBtn, { borderColor: tokens.l1Border }]}
              >
                <Text style={[styles.archiveText, { color: tokens.textAccent }]}>收进年轮册</Text>
              </Pressable>
            ) : null}
          </View>
        </GlassSurface>
      </Pressable>
    );
  };

  return (
    <Screen safeAreaBottom>
      <View style={styles.flex}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <Pressable onPress={() => router.back()} style={styles.backRow}>
            <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
          </Pressable>

          <Text style={[styles.heading, { color: tokens.textPrimary }]}>情感胶囊</Text>
          <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
            写下心意封存起来，拆封前严格保密
          </Text>

          <LocalDemoBanner subject="情感胶囊" />

          {/* Dual Tabs */}
          <GlassSurface level="L1" borderRadius={22} contentStyle={styles.tabBar}>
            <Pressable
              onPress={() => setActiveTab('received')}
              style={[
                styles.tabItem,
                activeTab === 'received' && { backgroundColor: tokens.tabBarActiveBg },
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: activeTab === 'received' ? tokens.textAccent : tokens.textSecondary },
                ]}
              >
                TA 寄来的（{partitioned.receivedActive.length}）
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setActiveTab('sent')}
              style={[
                styles.tabItem,
                activeTab === 'sent' && { backgroundColor: tokens.tabBarActiveBg },
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: activeTab === 'sent' ? tokens.textAccent : tokens.textSecondary },
                ]}
              >
                我寄出的（{partitioned.sentActive.length}）
              </Text>
            </Pressable>
          </GlassSurface>

          {notice ? (
            <Text style={[styles.notice, { color: tokens.textAccent }]}>{notice}</Text>
          ) : null}

          {activeList.length === 0 ? (
            <GlassSurface level="L1" contentStyle={styles.emptyCard}>
              <Text style={[styles.emptyTitle, { color: tokens.textPrimary }]}>
                {activeTab === 'received' ? '暂时没有待拆封的胶囊' : '还没有寄出过情感胶囊'}
              </Text>
              <Text style={[styles.emptySub, { color: tokens.textSecondary }]}>
                点击底部「寄一枚情感胶囊」，写一段话或留一段可选原声
              </Text>
            </GlassSurface>
          ) : (
            <View style={styles.list}>{activeList.map(renderCard)}</View>
          )}

          {/* Collapsible Ring Archive (年轮册) */}
          <View style={styles.ringSection}>
            <Pressable
              onPress={() => setRingExpanded((prev) => !prev)}
              style={[styles.ringHeader, { borderColor: tokens.l1Border }]}
            >
              <Text style={[styles.ringTitle, { color: tokens.textSecondary }]}>
                年轮册（{ringList.length}）· 拆封满 7 天自动归档
              </Text>
              <Text style={[styles.ringArrow, { color: tokens.textAccent }]}>
                {ringExpanded ? '收起 ▲' : '展开 ▼'}
              </Text>
            </Pressable>
            {ringExpanded ? (
              ringList.length === 0 ? (
                <Text style={[styles.ringEmpty, { color: tokens.textSecondary }]}>
                  还没有归档到年轮册的胶囊
                </Text>
              ) : (
                <View style={styles.list}>{ringList.map(renderCard)}</View>
              )
            ) : null}
          </View>
        </ScrollView>

        {/* Floating Amber CTA */}
        <View style={styles.fabWrap}>
          <Pressable onPress={handleOpenSealSheet} style={styles.fabPress}>
            <LinearGradient
              colors={tokens.ctaGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.fabGradient}
            >
              <Text style={styles.fabText}>寄一枚情感胶囊</Text>
            </LinearGradient>
          </Pressable>
        </View>
      </View>

      <CapsuleSealSheet
        visible={sealSheetOpen}
        initialDraft={draft}
        onClose={() => setSealSheetOpen(false)}
        onPreview={(nextDraft) => {
          setDraft(nextDraft);
          setSealSheetOpen(false);
          router.push('/emotion/capsule-result' as never);
        }}
      />

      <CapsuleUnsealSheet
        visible={selectedMasked !== null}
        capsule={selectedMasked}
        onClose={() => setSelectedCapsuleId(null)}
        onUnseal={unsealCapsule}
        onArchive={archiveCapsule}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 112,
    gap: 14,
  },
  backRow: { alignSelf: 'flex-start', paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  heading: { fontSize: 26, fontWeight: '700' },
  subheading: { fontSize: 13 },
  tabBar: {
    flexDirection: 'row',
    padding: 4,
    gap: 4,
  },
  tabItem: {
    flex: 1,
    height: 38,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: { fontSize: 13, fontWeight: '600' },
  notice: { fontSize: 12, textAlign: 'center' },
  list: { gap: 10 },
  card: { padding: 16, gap: 10 },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  emotionIcon: { width: 32, height: 32 },
  cardTitleWrap: { flex: 1, gap: 2 },
  cardTitle: { fontSize: 14, fontWeight: '700' },
  cardMeta: { fontSize: 11 },
  badge: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: 170,
  },
  badgeText: { fontSize: 10, fontWeight: '600' },
  sealedPreview: { fontSize: 13, fontStyle: 'italic' },
  bodyPreview: { fontSize: 14, lineHeight: 20 },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timeText: { fontSize: 11 },
  cancelBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  cancelText: { color: '#F28B82', fontSize: 11, fontWeight: '600' },
  archiveBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  archiveText: { fontSize: 11, fontWeight: '600' },
  emptyCard: { padding: 22, alignItems: 'center', gap: 6 },
  emptyTitle: { fontSize: 14, fontWeight: '600' },
  emptySub: { fontSize: 12, textAlign: 'center', lineHeight: 18 },
  ringSection: { gap: 10, marginTop: 6 },
  ringHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  ringTitle: { fontSize: 12, fontWeight: '600' },
  ringArrow: { fontSize: 11, fontWeight: '600' },
  ringEmpty: { fontSize: 12, textAlign: 'center', paddingVertical: 8 },
  fabWrap: {
    position: 'absolute',
    left: 24,
    right: 24,
    bottom: 24,
    alignItems: 'center',
  },
  fabPress: {
    width: '100%',
    maxWidth: 320,
    height: 50,
    borderRadius: 25,
    overflow: 'hidden',
  },
  fabGradient: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabText: { color: '#260F00', fontSize: 15, fontWeight: '700' },
});
