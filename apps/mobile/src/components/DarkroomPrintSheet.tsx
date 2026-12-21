import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewStyle,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Flashlight, Sun } from 'lucide-react-native';

import {
  DARKROOM_SNAP_LIFT_Y,
  DARKROOM_TOGGLE_LIFT_Y,
  clampDarkroomLiftY,
  darkroomRevealForLift,
  isHeldToWarmLight,
  shouldSnapToWarmLight,
} from '../room/darkroomReveal';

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
import { PrimaryButton, SecondaryButton } from './Buttons';
import { GlassSurface } from './GlassSurface';

// Reanimated Animated.View JSX types recurse infinitely against this RN
// version (same workaround as ConflictFloatingOverlay).
const AnimatedStageView = (Animated as unknown as {
  createAnimatedComponent: (component: unknown) => unknown;
}).createAnimatedComponent(View) as ComponentType<{
  style?: unknown;
  children?: ReactNode;
  pointerEvents?: 'none' | 'auto' | 'box-none' | 'box-only';
}>;

const SPROCKETS = [0, 1, 2, 3, 4, 5, 6];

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
  const [developing, setDeveloping] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [heldToLight, setHeldToLight] = useState(false);

  // Negative lift-to-warm-light stage: one reveal progress drives the
  // negative/positive crossfade, frame lift and lamp halo together.
  const reveal = useSharedValue(0);
  const liftY = useSharedValue(0);
  const developOpacity = useSharedValue(0);

  const resetFrameLight = () => {
    reveal.value = withTiming(0, { duration: 180 });
    liftY.value = withSpring(0, { damping: 18, stiffness: 180 });
    setHeldToLight(false);
  };

  useEffect(() => {
    if (!visible) {
      setErrorHint(null);
      setFullWallChoice(null);
      setDeveloping(false);
      setStatusMessage(null);
      reveal.value = 0;
      liftY.value = 0;
      developOpacity.value = 0;
      setHeldToLight(false);
    }
  }, [visible, reveal, liftY, developOpacity]);

  const liftGesture = useMemo(
    () =>
      Gesture.Pan()
        .onUpdate((e) => {
          const clampedUp = clampDarkroomLiftY(e.translationY);
          liftY.value = clampedUp;
          const progress = darkroomRevealForLift(clampedUp);
          reveal.value = progress;
          runOnJS(setHeldToLight)(isHeldToWarmLight(progress));
        })
        .onEnd(() => {
          if (shouldSnapToWarmLight(reveal.value)) {
            reveal.value = withTiming(1, { duration: 220 });
            liftY.value = withSpring(DARKROOM_SNAP_LIFT_Y, { damping: 16, stiffness: 160 });
            runOnJS(setHeldToLight)(true);
          } else {
            reveal.value = withTiming(0, { duration: 220 });
            liftY.value = withSpring(0, { damping: 16, stiffness: 180 });
            runOnJS(setHeldToLight)(false);
          }
        }),
    [liftY, reveal],
  );

  const toggleHoldToLight = () => {
    const next = !heldToLight;
    setHeldToLight(next);
    reveal.value = withTiming(next ? 1 : 0, {
      duration: 360,
      easing: Easing.out(Easing.cubic),
    });
    liftY.value = withSpring(next ? DARKROOM_TOGGLE_LIFT_Y : 0, {
      damping: 18,
      stiffness: 170,
    });
  };

  const liftedFrameStyle = useAnimatedStyle<ViewStyle>(() => ({
    transform: [
      { translateY: liftY.value },
      { scale: interpolate(reveal.value, [0, 1], [0.96, 1.03]) },
    ],
  }));
  const positiveLayerStyle = useAnimatedStyle<ViewStyle>(() => ({
    opacity: reveal.value,
  }));
  const negativeLayerStyle = useAnimatedStyle<ViewStyle>(() => ({
    opacity: interpolate(reveal.value, [0, 1], [1, 0]),
  }));
  const lightHaloStyle = useAnimatedStyle<ViewStyle>(() => ({
    opacity: interpolate(reveal.value, [0, 1], [0.22, 0.88]),
    transform: [{ scale: interpolate(reveal.value, [0, 1], [0.85, 1.18]) }],
  }));
  const safelightStyle = useAnimatedStyle<ViewStyle>(() => ({
    opacity: interpolate(developOpacity.value, [0, 0.5, 1], [0.75, 0.45, 0]),
  }));

  // Only show status cards that actually have a photo (darkroom prints require an image).
  const statusCardChoices = useMemo(
    () => [
      ...(myCard && myCard.photoUrl
        ? [{ id: myCard.id, label: `我的状态卡 · ${myCard.note || myCard.emotion}`, photoUrl: myCard.photoUrl }]
        : []),
      ...(partnerCard && partnerCard.photoUrl
        ? [{ id: partnerCard.id, label: `TA 的状态卡 · ${partnerCard.note || partnerCard.emotion}`, photoUrl: partnerCard.photoUrl }]
        : []),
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
        resetFrameLight();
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

  const handleCommit = async (replaceSlotIndex?: number) => {
    if (developing) return;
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
    // Darkroom safelight developing beat before the print goes on the wall.
    setDeveloping(true);
    setStatusMessage('暗房安全灯显影中…');
    developOpacity.value = 0;
    developOpacity.value = withTiming(1, {
      duration: 1200,
      easing: Easing.inOut(Easing.quad),
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 950));
      const result = onSubmit(buildPayload(replaceSlotIndex));
      if (result.status === 'full_requires_choice') {
        setFullWallChoice(result.existingPrints);
        setStatusMessage(null);
        return;
      }
      setStatusMessage('已用木夹子挂上房间晾片墙');
      setFullWallChoice(null);
      setNote('');
      setPhotoUrl(null);
      setSelectedSourceId(null);
      onClose();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : '冲印失败，请稍后重试');
    } finally {
      setDeveloping(false);
    }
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
                        <SecondaryButton
                          compact
                          label="先取下"
                          onPress={() => {
                            onRemoveSlot(item.slotIndex);
                            setFullWallChoice(null);
                          }}
                        />
                        <PrimaryButton
                          compact
                          label="替换"
                          onPress={() => void handleCommit(item.slotIndex)}
                        />
                      </View>
                    </View>
                  ))}
                </ScrollView>
                <SecondaryButton
                  label="返回编辑"
                  onPress={() => setFullWallChoice(null)}
                />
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
                          resetFrameLight();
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
                              resetFrameLight();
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

                {photoUrl ? (
                  <View style={styles.lightStage}>
                    <AnimatedStageView style={[styles.warmLampBeam, lightHaloStyle]}>
                      <LinearGradient
                        colors={['rgba(244, 184, 106, 0.55)', 'rgba(244, 184, 106, 0)']}
                        style={StyleSheet.absoluteFill}
                      />
                    </AnimatedStageView>
                    <View style={styles.lampHintRow}>
                      <Sun size={14} color={tokens.textAccent} />
                      <Text style={[styles.lampHintText, { color: tokens.textAccent }]}>
                        {heldToLight
                          ? '暖灯显影中 · 已还原正片色彩'
                          : '向上拖起底片举向暖灯，查看负片转正片'}
                      </Text>
                    </View>

                    <GestureDetector gesture={liftGesture}>
                      <AnimatedStageView style={[styles.filmFrameCard, liftedFrameStyle]}>
                        <View style={styles.sprocketRow}>
                          {SPROCKETS.map((sp) => (
                            <View key={`top-${sp}`} style={styles.sprocketHole} />
                          ))}
                        </View>
                        <View style={styles.frameViewport}>
                          {/* Negative layer: photo under the orange film mask */}
                          <AnimatedStageView
                            style={[StyleSheet.absoluteFill, negativeLayerStyle]}
                          >
                            <Image
                              source={{ uri: photoUrl }}
                              style={styles.frameImage}
                              resizeMode="cover"
                            />
                            <View style={styles.negativeMask} />
                          </AnimatedStageView>

                          {/* Positive layer revealed under the warm light */}
                          <AnimatedStageView
                            style={[StyleSheet.absoluteFill, positiveLayerStyle]}
                          >
                            <Image
                              source={{ uri: photoUrl }}
                              style={styles.frameImage}
                              resizeMode="cover"
                            />
                          </AnimatedStageView>

                          {/* Darkroom red safelight developing overlay */}
                          <AnimatedStageView
                            pointerEvents="none"
                            style={[styles.safelightOverlay, safelightStyle]}
                          />
                        </View>
                        <View style={styles.sprocketRow}>
                          {SPROCKETS.map((sp) => (
                            <View key={`bot-${sp}`} style={styles.sprocketHole} />
                          ))}
                        </View>
                      </AnimatedStageView>
                    </GestureDetector>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={heldToLight ? '放回底片' : '举到暖灯下'}
                      onPress={toggleHoldToLight}
                      style={[styles.holdBtn, { borderColor: tokens.l1Border }]}
                    >
                      <Flashlight size={15} color={tokens.textAccent} />
                      <Text style={[styles.holdBtnText, { color: tokens.textAccent }]}>
                        {heldToLight ? '放回底片' : '举到暖灯下'}
                      </Text>
                    </Pressable>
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

                {statusMessage ? (
                  <Text style={[styles.errorHint, { color: tokens.textAccent }]}>
                    {statusMessage}
                  </Text>
                ) : null}

                <View style={styles.actions}>
                  <SecondaryButton flex label="取消" onPress={onClose} />
                  <PrimaryButton
                    flex
                    label={developing ? '显影中…' : '冲印上墙'}
                    onPress={() => void handleCommit()}
                  />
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
  lightStage: {
    alignItems: 'center',
    gap: 8,
    paddingTop: 26,
    overflow: 'visible',
  },
  warmLampBeam: {
    position: 'absolute',
    top: -8,
    width: 220,
    height: 150,
    borderRadius: 110,
    overflow: 'hidden',
  },
  lampHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  lampHintText: {
    fontSize: 12,
    fontWeight: '600',
  },
  filmFrameCard: {
    width: '82%',
    backgroundColor: '#17100B',
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
    gap: 6,
  },
  sprocketRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  sprocketHole: {
    width: 14,
    height: 9,
    borderRadius: 2,
    backgroundColor: 'rgba(244, 220, 190, 0.85)',
  },
  frameViewport: {
    height: 168,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: '#241610',
  },
  frameImage: {
    width: '100%',
    height: '100%',
  },
  negativeMask: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(198, 96, 36, 0.58)',
  },
  safelightOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(190, 40, 26, 0.55)',
  },
  holdBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  holdBtnText: {
    fontSize: 12,
    fontWeight: '700',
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
});
