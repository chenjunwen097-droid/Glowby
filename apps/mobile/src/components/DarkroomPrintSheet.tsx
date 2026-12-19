import { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import {
  POLAROID_NOTE_MAX_CHARS,
  ROOM_PHOTO_WALL_LIMIT,
  clampPolaroidDimensions,
  formatSlotTag,
  type DarkroomPrintSourceType,
  type PlanPhotoWallAddInput,
  type PlanPhotoWallAddResult,
  type RoomPrintDto,
} from '../state/room';
import { useCommonMemories, useStatusCards } from '../providers';
import { useThemeTokens } from '../theme';
import { GlassSurface } from './GlassSurface';

export interface DarkroomPrintSheetProps {
  visible: boolean;
  prints: readonly RoomPrintDto[];
  onClose: () => void;
  onSubmit: (input: Omit<PlanPhotoWallAddInput, 'authorId' | 'id'>) => PlanPhotoWallAddResult;
  onRemoveSlot: (slotIndex: number) => void;
}

export function DarkroomPrintSheet({
  visible,
  prints,
  onClose,
  onSubmit,
  onRemoveSlot,
}: DarkroomPrintSheetProps) {
  const tokens = useThemeTokens();
  const { items: memoryItems } = useCommonMemories();
  const { myCard, partnerCard } = useStatusCards();

  const [sourceType, setSourceType] = useState<DarkroomPrintSourceType>('upload');
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [rawDims, setRawDims] = useState({ width: 1600, height: 1200 });
  const [note, setNote] = useState('');
  const [errorHint, setErrorHint] = useState<string | null>(null);
  const [fullWallChoice, setFullWallChoice] = useState<RoomPrintDto[] | null>(null);

  useEffect(() => {
    if (!visible) {
      setErrorHint(null);
      setFullWallChoice(null);
    }
  }, [visible]);

  const statusCardChoices = useMemo(
    () => [
      ...(myCard ? [{ id: myCard.id, label: `我的状态卡 · ${myCard.note || myCard.emotion}`, photoUrl: myCard.photoUrl }] : []),
      ...(partnerCard ? [{ id: partnerCard.id, label: `TA 的状态卡 · ${partnerCard.note || partnerCard.emotion}`, photoUrl: partnerCard.photoUrl }] : []),
    ],
    [myCard, partnerCard],
  );

  const clamped = clampPolaroidDimensions(rawDims.width, rawDims.height);

  if (!visible) return null;

  const handlePickPhoto = async () => {
    setErrorHint(null);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.72,
        base64: true,
      });
      if (!res.canceled && res.assets[0]) {
        const asset = res.assets[0];
        const mime = asset.mimeType || 'image/jpeg';
        setPhotoUrl(asset.base64 ? `data:${mime};base64,${asset.base64}` : asset.uri);
        setSelectedSourceId(null);
        setRawDims({ width: asset.width || 1600, height: asset.height || 1200 });
      }
    } catch {
      setErrorHint('暂时无法打开相册，请检查相册权限后重试');
    }
  };

  const buildPayload = (replaceSlotIndex?: number) => ({
    sourceType,
    sourceId: selectedSourceId,
    photoUrl,
    width: rawDims.width,
    height: rawDims.height,
    note,
    replaceSlotIndex,
  });

  const handleCommit = (replaceSlotIndex?: number) => {
    setErrorHint(null);
    if (replaceSlotIndex === undefined) {
      if (sourceType === 'upload' && !photoUrl) {
        setErrorHint('请先从手机相册选择一张照片');
        return;
      }
      if ((sourceType === 'memory' || sourceType === 'status_card') && !selectedSourceId) {
        setErrorHint(sourceType === 'memory' ? '请先选择一条共同回忆' : '请先选择一张状态卡片');
        return;
      }
    }
    const result = onSubmit(buildPayload(replaceSlotIndex));
    if (result.status === 'full_requires_choice') {
      setFullWallChoice(result.existingPrints);
      return;
    }
    setFullWallChoice(null);
    setNote('');
    setPhotoUrl(null);
    setSelectedSourceId(null);
    onClose();
  };

  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheetWrap} onPress={() => {}}>
          <GlassSurface level="L2" opaque borderRadius={24} contentStyle={styles.content}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: tokens.textPrimary }]}>暗房冲印</Text>
              <View style={[styles.meter, { backgroundColor: tokens.tabBarActiveBg }]}>
                <Text style={[styles.meterText, { color: tokens.textAccent }]}>
                  照片墙 {prints.length}/{ROOM_PHOTO_WALL_LIMIT}
                </Text>
              </View>
            </View>

            {fullWallChoice ? (
              <View style={styles.fullBox}>
                <Text style={[styles.fullTitle, { color: tokens.textAccent }]}>
                  照片墙已满 30 张
                </Text>
                <Text style={[styles.fullDesc, { color: tokens.textSecondary }]}>
                  请选择一张旧拍立得进行替换，或先取下一张。原共同回忆、状态卡和聊天里的照片不会删除。
                </Text>
                <ScrollView style={styles.fullList} contentContainerStyle={styles.fullListInner}>
                  {fullWallChoice.map((item) => (
                    <View
                      key={item.slotIndex}
                      style={[styles.fullRow, { borderColor: tokens.l1Border }]}
                    >
                      <View style={styles.fullMeta}>
                        <Text style={[styles.fullSlot, { color: tokens.textPrimary }]}>
                          #{formatSlotTag(item.slotIndex)}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={[styles.fullNote, { color: tokens.textSecondary }]}
                        >
                          {item.note || '未写手记的拍立得'}
                        </Text>
                      </View>
                      <View style={styles.fullBtns}>
                        <Pressable
                          onPress={() => {
                            onRemoveSlot(item.slotIndex);
                            setFullWallChoice(null);
                          }}
                          style={[styles.miniBtn, { borderColor: tokens.l1Border }]}
                        >
                          <Text style={[styles.miniBtnText, { color: tokens.textSecondary }]}>
                            先取下
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => handleCommit(item.slotIndex)}
                          style={[styles.miniBtn, { borderColor: tokens.textAccent }]}
                        >
                          <Text style={[styles.miniBtnText, { color: tokens.textAccent }]}>
                            替换
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </ScrollView>
                <Pressable
                  onPress={() => setFullWallChoice(null)}
                  style={[styles.secondaryBtn, { borderColor: tokens.l1Border }]}
                >
                  <Text style={[styles.secondaryText, { color: tokens.textSecondary }]}>
                    返回编辑
                  </Text>
                </Pressable>
              </View>
            ) : (
              <>
                <View style={styles.tabRow}>
                  {(
                    [
                      ['upload', '手机相册'],
                      ['memory', '共同回忆'],
                      ['status_card', '状态卡片'],
                    ] as const
                  ).map(([key, label]) => {
                    const active = sourceType === key;
                    return (
                      <Pressable
                        key={key}
                        onPress={() => {
                          setSourceType(key);
                          setSelectedSourceId(null);
                          setPhotoUrl(null);
                          setRawDims({ width: 1600, height: 1200 });
                          setErrorHint(null);
                        }}
                        style={[
                          styles.tabChip,
                          {
                            borderColor: active ? tokens.textAccent : tokens.l1Border,
                            backgroundColor: active ? tokens.tabBarActiveBg : 'transparent',
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.tabChipText,
                            { color: active ? tokens.textAccent : tokens.textSecondary },
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {sourceType === 'upload' ? (
                  <Pressable
                    onPress={handlePickPhoto}
                    style={[styles.pickerBox, { borderColor: tokens.l1Border }]}
                  >
                    <Text style={[styles.pickerTitle, { color: tokens.textPrimary }]}>
                      {photoUrl ? '已选定照片 · 点此更换' : '从手机相册选择一张照片'}
                    </Text>
                    <Text style={[styles.pickerHint, { color: tokens.textSecondary }]}>
                      墙面渲染缩放至 {clamped.width}×{clamped.height}（关 mipmap，严守显存预算）
                    </Text>
                  </Pressable>
                ) : null}

                {sourceType === 'memory' ? (
                  <ScrollView style={styles.sourceList} contentContainerStyle={styles.sourceInner}>
                    {memoryItems.length === 0 ? (
                      <Text style={[styles.emptyText, { color: tokens.textSecondary }]}>
                        暂无共同回忆条目，可切换「手机相册」导入
                      </Text>
                    ) : (
                      memoryItems.slice(0, 8).map((item) => {
                        const active = selectedSourceId === item.id;
                        return (
                          <Pressable
                            key={item.id}
                            onPress={() => {
                              setSelectedSourceId(item.id);
                              setPhotoUrl(item.photoUrl);
                              if (!note) setNote(item.body.slice(0, POLAROID_NOTE_MAX_CHARS));
                            }}
                            style={[
                              styles.choiceRow,
                              {
                                borderColor: active ? tokens.textAccent : tokens.l1Border,
                                backgroundColor: active ? tokens.tabBarActiveBg : 'transparent',
                              },
                            ]}
                          >
                            <Text
                              numberOfLines={1}
                              style={[styles.choiceText, { color: tokens.textPrimary }]}
                            >
                              {item.body}
                            </Text>
                          </Pressable>
                        );
                      })
                    )}
                  </ScrollView>
                ) : null}

                {sourceType === 'status_card' ? (
                  <View style={styles.sourceInner}>
                    {statusCardChoices.length === 0 ? (
                      <Text style={[styles.emptyText, { color: tokens.textSecondary }]}>
                        当前暂无 48h 生效状态卡，可切换其他来源
                      </Text>
                    ) : (
                      statusCardChoices.map((card) => {
                        const active = selectedSourceId === card.id;
                        return (
                          <Pressable
                            key={card.id}
                            onPress={() => {
                              setSelectedSourceId(card.id);
                              setPhotoUrl(card.photoUrl);
                            }}
                            style={[
                              styles.choiceRow,
                              {
                                borderColor: active ? tokens.textAccent : tokens.l1Border,
                                backgroundColor: active ? tokens.tabBarActiveBg : 'transparent',
                              },
                            ]}
                          >
                            <Text
                              numberOfLines={1}
                              style={[styles.choiceText, { color: tokens.textPrimary }]}
                            >
                              {card.label}
                            </Text>
                          </Pressable>
                        );
                      })
                    )}
                  </View>
                ) : null}

                <View style={styles.noteWrap}>
                  <TextInput
                    value={note}
                    onChangeText={(text) => setNote(text.slice(0, POLAROID_NOTE_MAX_CHARS))}
                    maxLength={POLAROID_NOTE_MAX_CHARS}
                    placeholder="拍立得背面手记（选填，最多 120 字）"
                    placeholderTextColor={tokens.textSecondary}
                    style={[
                      styles.noteInput,
                      { borderColor: tokens.l1Border, color: tokens.textPrimary },
                    ]}
                  />
                  <Text style={[styles.charCount, { color: tokens.textSecondary }]}>
                    {note.length}/{POLAROID_NOTE_MAX_CHARS}
                  </Text>
                </View>

                {errorHint ? (
                  <Text style={[styles.errorHint, { color: tokens.textAccent }]}>{errorHint}</Text>
                ) : null}

                <View style={styles.actions}>
                  <Pressable
                    onPress={onClose}
                    style={[styles.secondaryBtn, { borderColor: tokens.l1Border }]}
                  >
                    <Text style={[styles.secondaryText, { color: tokens.textSecondary }]}>
                      取消
                    </Text>
                  </Pressable>
                  <Pressable onPress={() => handleCommit()} style={styles.primaryWrap}>
                    <LinearGradient
                      colors={tokens.ctaGradient}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={styles.primaryBtn}
                    >
                      <Text style={styles.primaryText}>冲印上墙</Text>
                    </LinearGradient>
                  </Pressable>
                </View>
              </>
            )}
          </GlassSurface>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(10,6,3,0.62)',
    paddingHorizontal: 12,
    paddingBottom: 16,
  },
  sheetWrap: {
    width: '100%',
  },
  content: {
    padding: 18,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  meter: {
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  meterText: {
    fontSize: 12,
    fontWeight: '700',
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tabChip: {
    flex: 1,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  pickerBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 14,
    paddingVertical: 18,
    paddingHorizontal: 14,
    alignItems: 'center',
    gap: 4,
  },
  pickerTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  pickerHint: {
    fontSize: 11,
    textAlign: 'center',
  },
  sourceList: {
    maxHeight: 148,
  },
  sourceInner: {
    gap: 8,
  },
  choiceRow: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  choiceText: {
    fontSize: 13,
  },
  emptyText: {
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 16,
  },
  noteWrap: {
    gap: 4,
  },
  noteInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  charCount: {
    fontSize: 11,
    textAlign: 'right',
  },
  errorHint: {
    fontSize: 12,
    textAlign: 'center',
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
    fontSize: 14,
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
  fullBox: {
    gap: 10,
  },
  fullTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  fullDesc: {
    fontSize: 12,
    lineHeight: 18,
  },
  fullList: {
    maxHeight: 220,
  },
  fullListInner: {
    gap: 6,
  },
  fullRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  fullMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  fullSlot: {
    fontSize: 12,
    fontWeight: '700',
  },
  fullNote: {
    fontSize: 12,
    flexShrink: 1,
  },
  fullBtns: {
    flexDirection: 'row',
    gap: 6,
  },
  miniBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  miniBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
});
