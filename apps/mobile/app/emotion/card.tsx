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
import { GlassSurface, Screen } from '../../src/components';
import { useAuth, useStatusCards } from '../../src/providers';
import {
  EMOTION_LABELS,
  STATUS_CARD_MAX_NOTE_LENGTH,
  validateStatusCardNote,
} from '../../src/state/statusCard';
import { useThemeTokens } from '../../src/theme';

export default function StatusCardEditorScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { requestAccess } = useAuth();
  const { draft, setDraft } = useStatusCards();

  const [emotion, setEmotion] = useState<EmotionKey>(draft?.emotion ?? 'cozy');
  const [note, setNote] = useState(draft?.note ?? '');
  const [photoUrl, setPhotoUrl] = useState<string | null>(draft?.photoUrl ?? null);
  const [error, setError] = useState<string | null>(null);

  const handlePickPhoto = async (source: 'library' | 'camera') => {
    const decision = requestAccess('status_card_photo', '/emotion/card');
    if (decision.outcome !== 'allow') {
      return;
    }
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
      >
        <Pressable onPress={() => router.back()} style={styles.backRow}>
          <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
        </Pressable>

        <Text style={[styles.heading, { color: tokens.textPrimary }]}>写下此刻心情</Text>

        {/* Taped Polaroid Frame */}
        <GlassSurface level="L2" contentStyle={styles.polaroid}>
          <View style={[styles.tape, { backgroundColor: tokens.tabBarActiveBg }]} />

          <View style={[styles.photoSlot, { borderColor: tokens.l1Border }]}>
            {photoUrl ? (
              <Image source={{ uri: photoUrl }} style={styles.photoPreview} />
            ) : (
              <View style={styles.photoActionRow}>
                <Pressable
                  onPress={() => void handlePickPhoto('camera')}
                  style={[styles.photoActionBtn, { borderColor: tokens.l1Border }]}
                >
                  <Text style={[styles.photoPlaceholder, { color: tokens.textAccent }]}>
                    拍照添加
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void handlePickPhoto('library')}
                  style={[styles.photoActionBtn, { borderColor: tokens.l1Border }]}
                >
                  <Text style={[styles.photoPlaceholder, { color: tokens.textSecondary }]}>
                    从相册选图
                  </Text>
                </Pressable>
              </View>
            )}
          </View>

          {/* 6x2 Emotion Grid */}
          <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>选择心情</Text>
          <View style={styles.grid}>
            {EMOTION_KEYS.map((key) => {
              const selected = key === emotion;
              return (
                <Pressable
                  key={key}
                  onPress={() => setEmotion(key)}
                  style={[
                    styles.emotionCell,
                    selected && {
                      backgroundColor: tokens.tabBarActiveBg,
                      borderColor: tokens.textAccent,
                    },
                  ]}
                >
                  <Image source={EMOTION_ASSETS[key]} style={styles.emotionIcon} />
                  <Text
                    style={[
                      styles.emotionLabel,
                      { color: selected ? tokens.textAccent : tokens.textSecondary },
                    ]}
                  >
                    {EMOTION_LABELS[key]}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.noteHeader}>
            <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>此刻留言</Text>
            <Text style={[styles.counter, { color: tokens.textSecondary }]}>
              {note.length}/{STATUS_CARD_MAX_NOTE_LENGTH}
            </Text>
          </View>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="想对 TA 说点什么，或者只记录自己的这一刻..."
            placeholderTextColor={tokens.textSecondary}
            multiline
            maxLength={STATUS_CARD_MAX_NOTE_LENGTH}
            style={[styles.noteInput, { color: tokens.textPrimary, borderColor: tokens.l1Border }]}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Pressable onPress={handlePreview} style={styles.ctaWrap}>
            <LinearGradient
              colors={tokens.ctaGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.ctaBtn}
            >
              <Text style={styles.ctaText}>预览并发布</Text>
            </LinearGradient>
          </Pressable>
        </GlassSurface>
      </KeyboardAwareScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 40, gap: 14 },
  backRow: { alignSelf: 'flex-start', paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  heading: { fontSize: 24, fontWeight: '700' },
  polaroid: { padding: 18, gap: 12 },
  tape: {
    alignSelf: 'center',
    width: 68,
    height: 16,
    borderRadius: 4,
    marginTop: -6,
  },
  photoSlot: {
    height: 128,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoPreview: { width: '100%', height: '100%' },
  photoActionRow: { flexDirection: 'row', gap: 12 },
  photoActionBtn: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  photoPlaceholder: { fontSize: 13, fontWeight: '500' },
  sectionLabel: { fontSize: 13, fontWeight: '600' },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  emotionCell: {
    width: '15.2%',
    alignItems: 'center',
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    gap: 3,
  },
  emotionIcon: { width: 28, height: 28 },
  emotionLabel: { fontSize: 10, fontWeight: '500' },
  noteHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  counter: { fontSize: 12 },
  noteInput: {
    minHeight: 84,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  error: { color: '#F28B82', fontSize: 13 },
  ctaWrap: { height: 48, borderRadius: 24, overflow: 'hidden', marginTop: 4 },
  ctaBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#260F00', fontSize: 15, fontWeight: '700' },
});
