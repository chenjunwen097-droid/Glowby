import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import type { ConflictReviewDetailDto } from '../../contracts/conflictReview';
import { useThemeTokens } from '../../theme';
import { GlassSurface } from '../GlassSurface';

export interface ReviewPrivacyFooterProps {
  review: ConflictReviewDetailDto;
  onInviteShare: () => void;
  onAcceptShare: () => void;
  onRevokeShare: () => void;
  onArchiveCapsule: () => void;
  onArchiveMemory: () => void;
  onRequestDelete: () => void;
}

/**
 * Privacy controls & next-step actions inside the conflict review detail scroll body.
 */
export function ReviewPrivacyCard({
  review,
  onInviteShare,
  onAcceptShare,
  onRevokeShare,
  onArchiveCapsule,
  onArchiveMemory,
  onRequestDelete,
}: ReviewPrivacyFooterProps) {
  const tokens = useThemeTokens();
  const { share, visibility } = review;

  const statusLabel =
    visibility === 'shared'
      ? '双方已共同查看（各自视角已解锁）'
      : share.status === 'pending'
        ? share.role === 'owner'
          ? '已发送邀请，等待对方确认'
          : 'TA 邀请你共同查看这份复盘'
        : '仅自己私密可见';

  return (
    <GlassSurface level="L1" contentStyle={styles.card}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: tokens.textPrimary }]}>隐私掌控与后续</Text>
        <Text style={[styles.badge, { color: tokens.textAccent }]}>{statusLabel}</Text>
      </View>

      <View style={styles.btnGrid}>
        {share.status === 'pending' && share.role === 'invitee' ? (
          <Pressable
            accessibilityRole="button"
            onPress={onAcceptShare}
            style={[styles.actionBtn, { borderColor: tokens.textAccent, backgroundColor: tokens.tabBarActiveBg }]}
          >
            <Text style={[styles.actionText, { color: tokens.textAccent }]}>同意共同查看</Text>
          </Pressable>
        ) : visibility === 'shared' || share.status === 'pending' ? (
          <Pressable
            accessibilityRole="button"
            onPress={onRevokeShare}
            style={[styles.actionBtn, { borderColor: tokens.l1Border }]}
          >
            <Text style={[styles.actionText, { color: tokens.textSecondary }]}>切回仅自己可见</Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={onInviteShare}
            style={[styles.actionBtn, { borderColor: tokens.textAccent, backgroundColor: tokens.tabBarActiveBg }]}
          >
            <Text style={[styles.actionText, { color: tokens.textAccent }]}>邀请对方共同查看</Text>
          </Pressable>
        )}

        <Pressable
          accessibilityRole="button"
          onPress={onArchiveCapsule}
          style={[styles.actionBtn, { borderColor: tokens.l1Border }]}
        >
          <Text style={[styles.actionText, { color: tokens.textPrimary }]}>存入情绪胶囊</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={onArchiveMemory}
          style={[
            styles.actionBtn,
            { borderColor: tokens.l1Border },
            visibility !== 'shared' && styles.disabledBtn,
          ]}
        >
          <Text
            style={[
              styles.actionText,
              { color: visibility === 'shared' ? tokens.textPrimary : tokens.textSecondary },
            ]}
          >
            {review.archivedMemoryId ? '已留入回忆' : '存入共同记忆'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={onRequestDelete}
          style={[styles.actionBtn, { borderColor: 'rgba(242,139,130,0.45)' }]}
        >
          <Text style={[styles.actionText, { color: '#F28B82' }]}>删除本次记录</Text>
        </Pressable>
      </View>
    </GlassSurface>
  );
}

export function ReviewMediationBar({ onEnterMediation }: { onEnterMediation: () => void }) {
  const tokens = useThemeTokens();
  return (
    <View
      style={[
        styles.footerBar,
        {
          backgroundColor: tokens.overlayOpaqueBg,
          borderTopColor: tokens.l1Border,
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="进入双边调解室"
        onPress={onEnterMediation}
        style={styles.ctaWrap}
      >
        <LinearGradient
          colors={tokens.ctaGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.ctaBtn}
        >
          <Text style={styles.ctaText}>带着这些想法，进入双边调解室</Text>
        </LinearGradient>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 12 },
  headerRow: { gap: 4 },
  title: { fontSize: 15, fontWeight: '700' },
  badge: { fontSize: 12, fontWeight: '500' },
  btnGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionBtn: {
    width: '48.4%',
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledBtn: { opacity: 0.6 },
  actionText: { fontSize: 12, fontWeight: '600' },
  footerBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 14,
  },
  ctaWrap: { height: 48, borderRadius: 24, overflow: 'hidden' },
  ctaBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#260F00', fontSize: 14, fontWeight: '700' },
});
