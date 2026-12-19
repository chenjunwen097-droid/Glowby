import { useState } from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { EMOTION_ASSETS } from '../../src/assets/emotionAssets';
import { EMOTION_KEYS, type EmotionKey } from '../../src/assets/placeholderSpec';
import { getProfileAvatarLetter, getProfileDisplayName } from '../../src/auth/authValidation';
import { LocalDemoBanner, Screen } from '../../src/components';
import { useAuth, useStatusCards } from '../../src/providers';
import {
  EMOTION_LABELS,
  EMOTION_TINTS,
  STATUS_CARD_MAX_NOTE_LENGTH,
  validateStatusCardNote,
} from '../../src/state/statusCard';
import { useThemeMode, useThemeTokens } from '../../src/theme';

export default function StatusCardEditorScreen() {
  const mode = useThemeMode();
  const isDark = mode === 'dark';
  const tokens = useThemeTokens();
  const router = useRouter();
  const { user, tier, requestAccess } = useAuth();
  const { draft, setDraft } = useStatusCards();

  const [emotion, setEmotion] = useState<EmotionKey>(draft?.emotion ?? 'cozy');
  const [note, setNote] = useState(draft?.note ?? '');
  const [photoUrl, setPhotoUrl] = useState<string | null>(draft?.photoUrl ?? null);
  const [showPhotoChoices, setShowPhotoChoices] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedTint = EMOTION_TINTS[emotion];
  const authorLabel = tier === 'guest' ? '你' : getProfileDisplayName(user);
  const authorGlyph = tier === 'guest' ? '☺' : getProfileAvatarLetter(user);

  const cardSurfaceBg = isDark ? '#2B2017' : '#FCF9F2';
  const cardBorder = isDark ? 'rgba(243,211,156,0.18)' : 'rgba(138,94,52,0.10)';
  const photoSlotBg = isDark ? '#382A1E' : '#F4ECE3';
  const tapeBg = isDark ? 'rgba(244,196,130,0.34)' : 'rgba(229,184,136,0.68)';
  const backBtnBg = isDark ? 'rgba(46,34,24,0.88)' : 'rgba(255,252,246,0.92)';
  const tileBg = isDark ? 'rgba(42,30,20,0.82)' : 'rgba(255,252,246,0.94)';
  const tileBorder = isDark ? 'rgba(243,211,156,0.14)' : 'rgba(138,94,52,0.12)';
  const pillTagBg = isDark ? 'rgba(255,244,224,0.10)' : '#F2ECE4';
  const primaryInk = isDark ? '#FFF9EE' : '#2E1E12';
  const mutedInk = isDark ? 'rgba(228,212,199,0.72)' : '#6E5B4C';
  const placeholderInk = isDark ? 'rgba(228,212,199,0.44)' : '#9C8D81';

  const handlePhotoSlotPress = () => {
    const decision = requestAccess('status_card_photo', '/emotion/card');
    if (decision.outcome !== 'allow') {
      return;
    }
    setShowPhotoChoices((prev) => !prev);
  };

  const handlePickPhoto = async (source: 'library' | 'camera') => {
    const decision = requestAccess('status_card_photo', '/emotion/card');
    if (decision.outcome !== 'allow') {
      return;
    }
    setShowPhotoChoices(false);
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setError('需要相机权限才能拍照');
          return;
        }
        const result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          quality: 0.85,
        });
        if (!result.canceled && result.assets[0]?.uri) {
          setPhotoUrl(result.assets[0].uri);
        }
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        setPhotoUrl(result.assets[0].uri);
      }
    } catch {
      setError('选择照片失败，请稍后再试');
    }
  };

  const handlePreview = () => {
    const validation = validateStatusCardNote(note);
    if (!validation.valid) {
      setError(validation.error);
      return;
    }
    setError(null);
    setDraft({
      emotion,
      note: note.trim(),
      photoUrl,
    });
    router.push('/emotion/card-preview' as never);
  };

  return (
    <Screen safeAreaBottom>
      <KeyboardAwareScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Top Navigation Bar */}
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="返回"
            style={[
              styles.backBtn,
              { backgroundColor: backBtnBg, borderColor: tileBorder },
            ]}
          >
            <Text style={[styles.backChevron, { color: primaryInk }]}>‹</Text>
          </Pressable>
          <Text style={[styles.headerTitle, { color: primaryInk }]}>状态卡片</Text>
          <View style={styles.headerSpacer} />
        </View>

        <LocalDemoBanner subject="状态卡" />

        {/* Taped Tilted Polaroid Card */}
        <View style={styles.polaroidStage}>
          <View
            pointerEvents="none"
            style={[styles.tape, { backgroundColor: tapeBg }]}
          />
          <View
            style={[
              styles.polaroidShadow,
              { shadowColor: tokens.shadowColor },
            ]}
          >
            <View
              style={[
                styles.polaroidCard,
                { backgroundColor: cardSurfaceBg, borderColor: cardBorder },
              ]}
            >
              {/* Photo Slot */}
              <Pressable
                onPress={handlePhotoSlotPress}
                accessibilityRole="button"
                accessibilityLabel="轻点添一张此刻照片"
                style={[styles.photoSlot, { backgroundColor: photoSlotBg }]}
              >
                {photoUrl ? (
                  <>
                    <Image source={{ uri: photoUrl }} style={styles.photoPreview} />
                    <View style={styles.photoReplacePill}>
                      <Text style={styles.photoReplaceText}>更换照片</Text>
                    </View>
                  </>
                ) : (
                  <View style={styles.photoEmptyContent}>
                    <View
                      style={[
                        styles.photoEmotionHalo,
                        { backgroundColor: isDark ? selectedTint.darkBg : selectedTint.lightBg },
                      ]}
                    >
                      <Image source={EMOTION_ASSETS[emotion]} style={styles.photoEmotionIcon} />
                    </View>
                    <Text style={[styles.photoTitle, { color: primaryInk }]}>
                      轻点添一张此刻照片（可选）
                    </Text>
                    <Text style={[styles.photoHint, { color: mutedInk }]}>
                      不传照片也会保留这枚心情光影
                    </Text>
                  </View>
                )}
              </Pressable>

              {showPhotoChoices ? (
                <View style={styles.photoChoiceRow}>
                  <Pressable
                    onPress={() => void handlePickPhoto('camera')}
                    style={[
                      styles.photoChoiceBtn,
                      { backgroundColor: pillTagBg, borderColor: tileBorder },
                    ]}
                  >
                    <Text style={[styles.photoChoiceText, { color: primaryInk }]}>拍照</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handlePickPhoto('library')}
                    style={[
                      styles.photoChoiceBtn,
                      { backgroundColor: pillTagBg, borderColor: tileBorder },
                    ]}
                  >
                    <Text style={[styles.photoChoiceText, { color: primaryInk }]}>从相册选图</Text>
                  </Pressable>
                  {photoUrl ? (
                    <Pressable
                      onPress={() => {
                        setPhotoUrl(null);
                        setShowPhotoChoices(false);
                      }}
                      style={[
                        styles.photoChoiceBtn,
                        { backgroundColor: pillTagBg, borderColor: tileBorder },
                      ]}
                    >
                      <Text style={[styles.photoChoiceText, { color: '#C86452' }]}>移除</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              {/* Tag Pill + Character Counter */}
              <View style={styles.metaRow}>
                <View style={[styles.emotionTagPill, { backgroundColor: pillTagBg }]}>
                  <Image source={EMOTION_ASSETS[emotion]} style={styles.emotionTagIcon} />
                  <Text style={[styles.emotionTagLabel, { color: primaryInk }]}>
                    {EMOTION_LABELS[emotion]}
                  </Text>
                </View>
                <Text style={[styles.counter, { color: mutedInk }]}>
                  {note.length}/{STATUS_CARD_MAX_NOTE_LENGTH}
                </Text>
              </View>

              {/* Generous Polaroid Writing Area */}
              <TextInput
                value={note}
                onChangeText={(next) => {
                  setNote(next);
                  if (error) setError(null);
                }}
                placeholder="点击这里，在相纸下方写给 TA 的话..."
                placeholderTextColor={placeholderInk}
                multiline
                maxLength={STATUS_CARD_MAX_NOTE_LENGTH}
                style={[styles.noteInput, { color: primaryInk }]}
              />

              {error ? <Text style={[styles.error, { color: tokens.danger }]}>{error}</Text> : null}

              {/* Bottom Signature Line */}
              <View style={styles.authorRow}>
                <View
                  style={[
                    styles.authorBadge,
                    { backgroundColor: isDark ? '#F3D39C' : '#261C14' },
                  ]}
                >
                  <Text
                    style={[
                      styles.authorGlyph,
                      { color: isDark ? '#261C14' : '#F3D39C' },
                    ]}
                  >
                    {authorGlyph}
                  </Text>
                </View>
                <Text style={[styles.authorText, { color: mutedInk }]}>
                  来自 {authorLabel}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* 6x2 Emotion Grid */}
        <View style={styles.grid}>
          {EMOTION_KEYS.map((key) => {
            const selected = key === emotion;
            const tint = EMOTION_TINTS[key];
            return (
              <Pressable
                key={key}
                onPress={() => setEmotion(key)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={EMOTION_LABELS[key]}
                style={[
                  styles.emotionCell,
                  {
                    backgroundColor: selected
                      ? isDark
                        ? tint.darkBg
                        : tint.lightBg
                      : tileBg,
                    borderColor: selected ? tint.accent : tileBorder,
                  },
                  selected && styles.emotionCellSelected,
                ]}
              >
                <View
                  style={[
                    styles.gridIconCircle,
                    { backgroundColor: isDark ? tint.darkBg : tint.lightBg },
                  ]}
                >
                  <Image source={EMOTION_ASSETS[key]} style={styles.emotionIcon} />
                </View>
                <Text
                  style={[
                    styles.emotionLabel,
                    {
                      color: selected ? primaryInk : mutedInk,
                      fontWeight: selected ? '700' : '500',
                    },
                  ]}
                >
                  {EMOTION_LABELS[key]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Bottom Primary CTA */}
        <Pressable
          onPress={handlePreview}
          accessibilityRole="button"
          accessibilityLabel="预览我的状态"
          style={({ pressed }) => [styles.ctaWrap, pressed && styles.ctaPressed]}
        >
          <LinearGradient
            colors={tokens.ctaGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0.9 }}
            style={styles.ctaBtn}
          >
            <Text style={styles.ctaText}>→  预览我的状态</Text>
          </LinearGradient>
        </Pressable>
      </KeyboardAwareScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 32,
    gap: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backChevron: {
    fontSize: 24,
    lineHeight: 26,
    fontWeight: '400',
    marginTop: -2,
    marginLeft: -1,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  headerSpacer: {
    width: 38,
    height: 38,
  },
  polaroidStage: {
    paddingTop: 12,
    alignItems: 'stretch',
  },
  tape: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
    width: 82,
    height: 22,
    borderRadius: 3,
    zIndex: 10,
    transform: [{ rotate: '2deg' }],
  },
  polaroidShadow: {
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
    transform: [{ rotate: '-1.4deg' }],
  },
  polaroidCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 14,
    paddingBottom: 16,
    gap: 12,
  },
  photoSlot: {
    height: 176,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoPreview: {
    width: '100%',
    height: '100%',
  },
  photoReplacePill: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    backgroundColor: 'rgba(28,18,10,0.62)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  photoReplaceText: {
    color: '#FFF9EE',
    fontSize: 11,
    fontWeight: '600',
  },
  photoEmptyContent: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  photoEmotionHalo: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  photoEmotionIcon: {
    width: 44,
    height: 44,
  },
  photoTitle: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  photoHint: {
    fontSize: 12,
    textAlign: 'center',
  },
  photoChoiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  photoChoiceBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  photoChoiceText: {
    fontSize: 12,
    fontWeight: '600',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  emotionTagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  emotionTagIcon: {
    width: 18,
    height: 18,
  },
  emotionTagLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  counter: {
    fontSize: 12,
    fontWeight: '500',
  },
  noteInput: {
    minHeight: 168,
    fontSize: 16,
    lineHeight: 24,
    textAlignVertical: 'top',
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  error: {
    fontSize: 12,
    paddingHorizontal: 4,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 2,
    paddingTop: 4,
  },
  authorBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  authorGlyph: {
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 14,
  },
  authorText: {
    fontSize: 12,
    fontWeight: '500',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
    marginTop: 2,
  },
  emotionCell: {
    width: '15.4%',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 2,
    borderRadius: 15,
    borderWidth: 1,
    gap: 5,
  },
  emotionCellSelected: {
    borderWidth: 1.5,
  },
  gridIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emotionIcon: {
    width: 24,
    height: 24,
  },
  emotionLabel: {
    fontSize: 11,
  },
  ctaWrap: {
    height: 54,
    borderRadius: 27,
    overflow: 'hidden',
    marginTop: 2,
  },
  ctaPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.985 }],
  },
  ctaBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: {
    color: '#260F00',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
