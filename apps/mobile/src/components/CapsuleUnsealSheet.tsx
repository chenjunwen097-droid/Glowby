import { Image, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import { EMOTION_ASSETS } from '../assets/emotionAssets';
import type { MaskedCapsuleView } from '../state/capsule';
import { EMOTION_LABELS } from '../state/statusCard';
import { useThemeTokens } from '../theme';
import { CapsuleAudioPlayer } from './CapsuleAudioPlayer';
import { X } from 'lucide-react-native';
import { IconButton, PrimaryButton, SecondaryButton } from './Buttons';
import { GlassSurface } from './GlassSurface';

export interface CapsuleUnsealSheetProps {
  visible: boolean;
  capsule: MaskedCapsuleView | null;
  onClose: () => void;
  onUnseal: (capsuleId: string) => void;
  onArchive: (capsuleId: string) => void;
}

/**
 * Pure-software capsule unseal overlay (`spec.md` §2.3.10 & §6.2):
 * - Opaque `GlassSurface level="L2" opaque` backdrop prevents text ghosting.
 * - NO hardware doll playback button.
 * - Never renders body, transcript, or audio player while `isSealed` is true.
 */
export function CapsuleUnsealSheet({
  visible,
  capsule,
  onClose,
  onUnseal,
  onArchive,
}: CapsuleUnsealSheetProps) {
  const tokens = useThemeTokens();

  if (!visible || !capsule) {
    return null;
  }

  const showSealedCover = capsule.direction === 'received' && capsule.isSealed;
  const canUnseal = showSealedCover && capsule.isDelivered;
  const canArchive = !capsule.isSealed && capsule.capsuleArchivedAt === null;

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <GlassSurface
          level="L2"
          opaque
          borderRadius={28}
          style={styles.sheetOuter}
          contentStyle={styles.sheetContent}
        >
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              {capsule.emotion ? (
                <Image source={EMOTION_ASSETS[capsule.emotion]} style={styles.emotionIcon} />
              ) : null}
              <View>
                <Text style={[styles.title, { color: tokens.textPrimary }]}>
                  {capsule.senderLabel}
                </Text>
                <Text style={[styles.subtitle, { color: tokens.textSecondary }]}>
                  {capsule.emotion ? EMOTION_LABELS[capsule.emotion] : '封存信件'}
                  {capsule.isWelcomeDemo ? ' · 内置演示' : ''}
                </Text>
              </View>
            </View>
            <IconButton icon={X} label="关闭" size={32} onPress={onClose} />
          </View>

          {showSealedCover ? (
            <View style={styles.sealedBox}>
              <View style={[styles.waxSeal, { borderColor: tokens.textAccent, backgroundColor: tokens.tabBarActiveBg }]}>
                <Text style={[styles.waxText, { color: tokens.textAccent }]}>封</Text>
              </View>
              <Text style={[styles.sealedHint, { color: tokens.textSecondary }]}>
                {capsule.isDelivered
                  ? '这枚情感胶囊已封存（本机演示），轻点拆封后才能看到里面写了什么。'
                  : '尚未到达定时寄出时间，内容处于严密保护中。'}
              </Text>
              {capsule.hasVoice ? (
                <Text style={[styles.voiceTag, { color: tokens.textAccent }]}>
                  内含一段封存原声（拆封后可收听）
                </Text>
              ) : null}
              {canUnseal ? (
                <PrimaryButton label="轻点拆封" onPress={() => onUnseal(capsule.id)} />
              ) : null}
            </View>
          ) : (
            <ScrollView style={styles.bodyScroll} contentContainerStyle={styles.bodyContent}>
              {capsule.content ? (
                <Text style={[styles.letterText, { color: tokens.textPrimary }]}>
                  {capsule.content}
                </Text>
              ) : null}

              {capsule.audioUrl ? (
                <CapsuleAudioPlayer
                  uri={capsule.audioUrl}
                  durationSec={capsule.audioDurationSec}
                  label="点击收听封存的原声"
                />
              ) : null}

              {capsule.transcript ? (
                <View style={[styles.transcriptBox, { borderColor: tokens.l1Border }]}>
                  <Text style={[styles.transcriptLabel, { color: tokens.textSecondary }]}>
                    封存转写预览
                  </Text>
                  <Text style={[styles.transcriptText, { color: tokens.textPrimary }]}>
                    {capsule.transcript}
                  </Text>
                </View>
              ) : null}

              <View style={styles.footerActions}>
                {canArchive ? (
                  <SecondaryButton
                    flex
                    label="收进年轮册"
                    onPress={() => {
                      onArchive(capsule.id);
                      onClose();
                    }}
                  />
                ) : null}
                <SecondaryButton flex label="合上" onPress={onClose} />
              </View>
            </ScrollView>
          )}
        </GlassSurface>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,6,3,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  sheetOuter: {
    width: '100%',
    maxWidth: 380,
  },
  sheetContent: {
    padding: 20,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  emotionIcon: { width: 34, height: 34 },
  title: { fontSize: 16, fontWeight: '700' },
  subtitle: { fontSize: 12 },
  sealedBox: {
    alignItems: 'center',
    paddingVertical: 14,
    gap: 12,
  },
  waxSeal: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waxText: { fontSize: 24, fontWeight: '800' },
  sealedHint: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },
  voiceTag: { fontSize: 12, fontWeight: '600' },
  bodyScroll: { maxHeight: 360 },
  bodyContent: { gap: 14 },
  letterText: { fontSize: 15, lineHeight: 24 },
  transcriptBox: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 4,
  },
  transcriptLabel: { fontSize: 11, fontWeight: '600' },
  transcriptText: { fontSize: 13, lineHeight: 19 },
  footerActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
});
