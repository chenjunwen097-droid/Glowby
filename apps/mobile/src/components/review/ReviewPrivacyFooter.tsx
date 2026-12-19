import { StyleSheet, Text, View } from 'react-native';

import type { ConflictReviewDetailDto } from '../../contracts/conflictReview';
import { useThemeTokens } from '../../theme';
import { DangerButton, PrimaryButton, SecondaryButton } from '../Buttons';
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
          <PrimaryButton compact label="同意共同查看" onPress={onAcceptShare} />
        ) : visibility === 'shared' || share.status === 'pending' ? (
          <SecondaryButton compact label="切回仅自己可见" onPress={onRevokeShare} />
        ) : (
          <PrimaryButton compact label="邀请对方共同查看" onPress={onInviteShare} />
        )}

        <SecondaryButton compact label="存入情绪胶囊" onPress={onArchiveCapsule} />

        <SecondaryButton
          compact
          label={review.archivedMemoryId ? '已留入回忆' : '存入共同记忆'}
          onPress={onArchiveMemory}
          style={visibility !== 'shared' ? styles.disabledBtn : undefined}
        />

        <DangerButton compact label="删除本次记录" onPress={onRequestDelete} />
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
      <PrimaryButton
        label="带着这些想法，进入双边调解室"
        accessibilityLabel="进入双边调解室"
        onPress={onEnterMediation}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 12 },
  headerRow: { gap: 4 },
  title: { fontSize: 15, fontWeight: '700' },
  badge: { fontSize: 12, fontWeight: '500' },
  btnGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  disabledBtn: { opacity: 0.6 },
  footerBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 14,
  },
});
