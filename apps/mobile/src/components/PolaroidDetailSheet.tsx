import { useState } from 'react';
import { Image, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  createPolaroidDetailSession,
  editPolaroidDraft,
  resolvePolaroidSaveNote,
  syncPolaroidDetailSession,
  togglePolaroidFlip,
} from '../state/polaroidDetail';
import { POLAROID_NOTE_MAX_CHARS, formatSlotTag, type RoomPrintDto } from '../state/room';
import { useThemeTokens } from '../theme';
import { GlassSurface } from './GlassSurface';

export interface PolaroidDetailSheetProps {
  print: RoomPrintDto | null;
  onClose: () => void;
  onSaveNote: (slotIndex: number, note: string) => void;
  onRemove: (slotIndex: number) => void;
}

export function PolaroidDetailSheet({
  print,
  onClose,
  onSaveNote,
  onRemove,
}: PolaroidDetailSheetProps) {
  const tokens = useThemeTokens();
  const [session, setSession] = useState(() => createPolaroidDetailSession(print));

  // Reconcile with the latest print during render: switching prints (or
  // closing) resets, but a same-id external note update must not overwrite
  // an in-progress draft or flip the card back to its front.
  const syncedSession = syncPolaroidDetailSession(session, print);
  if (syncedSession !== session) {
    setSession(syncedSession);
  }
  const { flipped, draftNote } = syncedSession;

  if (!print) return null;

  const handleToggleFlip = () => {
    setSession((prev) => togglePolaroidFlip(syncPolaroidDetailSession(prev, print), print));
  };

  const slotTag = formatSlotTag(print.slotIndex);
  const sourceLabel =
    print.sourceType === 'upload'
      ? '手机相册冲印'
      : print.sourceType === 'status_card'
        ? '来自状态卡片'
        : '来自共同回忆';

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.cardWrap} onPress={() => {}}>
          <GlassSurface level="L2" opaque borderRadius={24} contentStyle={styles.content}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: tokens.textPrimary }]}>
                照片墙 #{slotTag}
              </Text>
              <Text style={[styles.sourceTag, { color: tokens.textAccent }]}>{sourceLabel}</Text>
            </View>

            {/* Polaroid card frame */}
            <Pressable
              onPress={handleToggleFlip}
              style={styles.polaroidFrame}
            >
              {!flipped ? (
                <View style={styles.frontPane}>
                  <View style={styles.photoBox}>
                    {print.photoUrl ? (
                      <Image
                        source={{ uri: print.photoUrl }}
                        style={styles.photoImage}
                        resizeMode="cover"
                      />
                    ) : (
                      <LinearGradient
                        colors={['#432E1E', '#8F6239', '#2E1E13']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.photoPlaceholder}
                      >
                        <Text style={styles.placeholderLabel}>2400K 暗房拍立得 #{slotTag}</Text>
                      </LinearGradient>
                    )}
                  </View>
                  <Text numberOfLines={1} style={styles.frontCaption}>
                    {print.note || '轻点卡片翻到背面查看手记'}
                  </Text>
                </View>
              ) : (
                <View style={styles.backPane}>
                  <Text style={styles.backTitle}>背面手记 · {slotTag}</Text>
                  <TextInput
                    value={draftNote}
                    onChangeText={(text) =>
                      setSession((prev) =>
                        editPolaroidDraft(syncPolaroidDetailSession(prev, print), text),
                      )
                    }
                    multiline
                    maxLength={POLAROID_NOTE_MAX_CHARS}
                    placeholder="写下这张照片背后的心意…"
                    placeholderTextColor="#9A7E65"
                    style={styles.noteInput}
                  />
                  <Text style={styles.charCount}>
                    {draftNote.length}/{POLAROID_NOTE_MAX_CHARS}
                  </Text>
                </View>
              )}
            </Pressable>

            <View style={styles.hintRow}>
              <Pressable onPress={handleToggleFlip}>
                <Text style={[styles.flipLink, { color: tokens.textAccent }]}>
                  {flipped ? '← 翻回正面照片' : '翻到背面手记 →'}
                </Text>
              </Pressable>
              <Text style={[styles.dimMeta, { color: tokens.textSecondary }]}>
                {print.thumbnailWidth}×{print.thumbnailHeight} 槽位
              </Text>
            </View>

            <View style={styles.actions}>
              <Pressable
                onPress={() => {
                  onRemove(print.slotIndex);
                }}
                style={[styles.secondaryBtn, { borderColor: tokens.l1Border }]}
              >
                <Text style={[styles.secondaryText, { color: tokens.textSecondary }]}>
                  从墙上取下
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  onSaveNote(print.slotIndex, resolvePolaroidSaveNote(syncedSession, print));
                }}
                style={styles.primaryWrap}
              >
                <LinearGradient
                  colors={tokens.ctaGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.primaryText}>保存并收起</Text>
                </LinearGradient>
              </Pressable>
            </View>
            <Text style={[styles.safeNote, { color: tokens.textSecondary }]}>
              取下仅从共享照片墙移除，不会删除原共同回忆、状态卡或聊天照片。
            </Text>
          </GlassSurface>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(10,6,3,0.68)',
    paddingHorizontal: 20,
  },
  cardWrap: {
    width: '100%',
    maxWidth: 360,
  },
  content: {
    padding: 18,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  sourceTag: {
    fontSize: 12,
    fontWeight: '600',
  },
  polaroidFrame: {
    backgroundColor: '#F4EEE2',
    borderRadius: 12,
    padding: 12,
    minHeight: 236,
  },
  frontPane: {
    gap: 10,
  },
  photoBox: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  photoPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderLabel: {
    color: '#F6E5CC',
    fontSize: 13,
    fontWeight: '600',
  },
  frontCaption: {
    color: '#4B3623',
    fontSize: 13,
    fontWeight: '500',
    textAlign: 'center',
  },
  backPane: {
    minHeight: 212,
    gap: 8,
    justifyContent: 'space-between',
  },
  backTitle: {
    color: '#5C4028',
    fontSize: 14,
    fontWeight: '700',
  },
  noteInput: {
    minHeight: 132,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(110,80,52,0.28)',
    backgroundColor: '#EFE6D5',
    padding: 10,
    color: '#3B2818',
    fontSize: 14,
    lineHeight: 20,
    textAlignVertical: 'top',
  },
  charCount: {
    color: '#8C6B4C',
    fontSize: 11,
    textAlign: 'right',
  },
  hintRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  flipLink: {
    fontSize: 13,
    fontWeight: '700',
  },
  dimMeta: {
    fontSize: 11,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryBtn: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    fontSize: 13,
    fontWeight: '600',
  },
  primaryWrap: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    overflow: 'hidden',
  },
  primaryBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    color: '#260F00',
    fontSize: 14,
    fontWeight: '700',
  },
  safeNote: {
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
  },
});
