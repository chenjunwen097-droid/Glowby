import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { GlassSurface, Screen } from '../src/components';
import { useAuth, useGuardReview } from '../src/providers';
import {
  GUARD_STATUS_LABELS,
  PREFERENCE_CATEGORY_LABELS,
  PREFERENCE_MAX_COUNT,
  PREFERENCE_MAX_LENGTH,
  RELATIONSHIP_STATE_LABELS,
  type PersonalPreference,
  type PreferenceCategory,
} from '../src/state/guardReview';
import { useThemeTokens } from '../src/theme';

const CATEGORIES: PreferenceCategory[] = [
  'communication_preference',
  'emotional_trigger',
  'soothing_style',
];

/**
 * `/relationship-profile` — 相处档案 (`spec.md` §2.3.4, ADR-0005).
 *
 * - Full CRUD for user's private「个人沟通偏好」(3 categories, <=240 chars, cap 15).
 * - Neutral 30-day「关系阶段评估」summary using discrete states only (no numeric scores).
 */
export default function RelationshipProfileScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { tier, requestAccess } = useAuth();
  const {
    guardStatus,
    preferences,
    preferenceError,
    addPreference,
    updatePreference,
    deletePreference,
    evaluations,
  } = useGuardReview();

  const [filter, setFilter] = useState<'all' | PreferenceCategory>('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftCategory, setDraftCategory] =
    useState<PreferenceCategory>('communication_preference');
  const [draftSummary, setDraftSummary] = useState('');

  const filtered = useMemo(
    () =>
      filter === 'all'
        ? preferences
        : preferences.filter((item) => item.category === filter),
    [preferences, filter],
  );

  const openNewEditor = () => {
    setEditingId(null);
    setDraftCategory(filter === 'all' ? 'communication_preference' : filter);
    setDraftSummary('');
    setEditorOpen(true);
  };

  const openEditEditor = (item: PersonalPreference) => {
    setEditingId(item.id);
    setDraftCategory(item.category);
    setDraftSummary(item.summary);
    setEditorOpen(true);
  };

  const [saving, setSaving] = useState(false);
  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const ok = editingId
        ? await updatePreference(editingId, draftCategory, draftSummary)
        : await addPreference(draftCategory, draftSummary);
      if (ok) {
        setEditorOpen(false);
        setEditingId(null);
        setDraftSummary('');
      }
    } finally {
      setSaving(false);
    }
  };

  if (tier === 'guest') {
    return (
      <Screen safeAreaBottom>
        <View style={styles.gateWrap}>
          <Pressable onPress={() => router.back()} style={styles.backRow}>
            <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
          </Pressable>
          <Text style={[styles.heading, { color: tokens.textPrimary }]}>相处档案</Text>
          <Text style={[styles.gateSub, { color: tokens.textSecondary }]}>
            登录后可维护仅归属你本人的沟通偏好，并在配对且开启沟通守护后查看阶段小结。
          </Text>
          <Pressable
            onPress={() => requestAccess('mamai_preferences', '/relationship-profile')}
            style={[styles.gateBtn, { backgroundColor: tokens.tabBarActiveBg }]}
          >
            <Text style={[styles.gateBtnText, { color: tokens.textAccent }]}>去登录</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  // Spec §2.3.4: show the 30-day neutral stage summary when available.
  const latestEval =
    evaluations.find((ev) => ev.windowLabel === '近 30 天') ?? evaluations[0] ?? null;

  return (
    <Screen safeAreaBottom>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.topRow}>
          <Pressable
            accessibilityLabel="返回"
            onPress={() => router.back()}
            style={styles.backRow}
          >
            <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
          </Pressable>
          <Pressable
            accessibilityLabel="打开麦麦守护与偏好"
            onPress={() => router.push('/profile/mamai-settings' as never)}
            style={[styles.shortcutPill, { borderColor: tokens.l1Border }]}
          >
            <Text style={[styles.shortcutText, { color: tokens.textAccent }]}>
              麦麦守护与偏好
            </Text>
          </Pressable>
        </View>

        <Text style={[styles.heading, { color: tokens.textPrimary }]}>相处档案</Text>
        <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
          个人沟通偏好仅你本人可见；关系阶段评估不打分、不贴标签
        </Text>

        {/* 30-day discrete Relationship Stage Evaluation */}
        <GlassSurface level="L2" contentStyle={styles.evalCard}>
          <View style={styles.evalHeader}>
            <Text style={[styles.sectionTitle, { color: tokens.textPrimary }]}>
              关系阶段评估
            </Text>
            <View
              style={[
                styles.statePill,
                {
                  borderColor:
                    guardStatus === 'active' ? tokens.textAccent : tokens.l1Border,
                  backgroundColor:
                    guardStatus === 'active' ? tokens.tabBarActiveBg : tokens.surfaceL1Bg,
                },
              ]}
            >
              <Text style={[styles.statePillText, { color: tokens.textAccent }]}>
                {guardStatus === 'active' && latestEval
                  ? RELATIONSHIP_STATE_LABELS[latestEval.state]
                  : GUARD_STATUS_LABELS[guardStatus]}
              </Text>
            </View>
          </View>
          <Text style={[styles.evalBody, { color: tokens.textSecondary }]}>
            {guardStatus === 'active' && latestEval
              ? latestEval.summary
              : guardStatus === 'active'
                ? '沟通守护已生效，阶段评估尚未生成；授权对话积累到足够证据后，这里会出现中性、克制的 30 天关系氛围小结。'
                : '双方同时开启「沟通守护」后，这里会定期更新中性、克制的 30 天关系氛围小结。'}
          </Text>
          <Text style={[styles.evalFoot, { color: tokens.textSecondary }]}>
            仅展示离散状态参考（平稳 / 留意 / 紧绷），绝不输出亲密度分数或百分比。
          </Text>
        </GlassSurface>

        {/* Personal Preferences header + add button */}
        <View style={styles.prefHeader}>
          <Text style={[styles.sectionTitle, { color: tokens.textPrimary }]}>
            个人沟通偏好（{preferences.length}/{PREFERENCE_MAX_COUNT}）
          </Text>
          <Pressable
            accessibilityLabel="新增偏好"
            onPress={openNewEditor}
            style={[styles.addPill, { backgroundColor: tokens.tabBarActiveBg }]}
          >
            <Text style={[styles.addPillText, { color: tokens.textAccent }]}>+ 新增</Text>
          </Pressable>
        </View>

        {preferenceError && !editorOpen ? (
          <Text style={[styles.errorText, { color: tokens.textAccent }]}>
            {preferenceError}
          </Text>
        ) : null}

        {/* Category Filter chips */}
        <View style={styles.filterRow}>
          <Pressable
            onPress={() => setFilter('all')}
            style={[
              styles.filterChip,
              {
                borderColor: filter === 'all' ? tokens.textAccent : tokens.l1Border,
                backgroundColor:
                  filter === 'all' ? tokens.tabBarActiveBg : tokens.surfaceL1Bg,
              },
            ]}
          >
            <Text
              style={[
                styles.filterText,
                { color: filter === 'all' ? tokens.textAccent : tokens.textSecondary },
              ]}
            >
              全部
            </Text>
          </Pressable>
          {CATEGORIES.map((cat) => {
            const active = filter === cat;
            return (
              <Pressable
                key={cat}
                onPress={() => setFilter(cat)}
                style={[
                  styles.filterChip,
                  {
                    borderColor: active ? tokens.textAccent : tokens.l1Border,
                    backgroundColor: active ? tokens.tabBarActiveBg : tokens.surfaceL1Bg,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterText,
                    { color: active ? tokens.textAccent : tokens.textSecondary },
                  ]}
                >
                  {PREFERENCE_CATEGORY_LABELS[cat]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Inline Editor Card (opaque Surface L2 background) */}
        {editorOpen ? (
          <View
            style={[
              styles.editorCard,
              {
                backgroundColor: tokens.overlayOpaqueBg,
                borderColor: tokens.textAccent,
              },
            ]}
          >
            <Text style={[styles.editorTitle, { color: tokens.textPrimary }]}>
              {editingId ? '编辑个人沟通偏好' : '新增个人沟通偏好'}
            </Text>
            <View style={styles.filterRow}>
              {CATEGORIES.map((cat) => {
                const selected = draftCategory === cat;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => setDraftCategory(cat)}
                    style={[
                      styles.filterChip,
                      {
                        borderColor: selected ? tokens.textAccent : tokens.l1Border,
                        backgroundColor: selected
                          ? tokens.tabBarActiveBg
                          : tokens.surfaceL1Bg,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterText,
                        { color: selected ? tokens.textAccent : tokens.textSecondary },
                      ]}
                    >
                      {PREFERENCE_CATEGORY_LABELS[cat]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <TextInput
              value={draftSummary}
              onChangeText={setDraftSummary}
              maxLength={PREFERENCE_MAX_LENGTH}
              multiline
              placeholder="例如：有分歧时先说感受，再慢慢找办法…"
              placeholderTextColor={tokens.textSecondary}
              style={[
                styles.editorInput,
                { color: tokens.textPrimary, borderColor: tokens.l1Border },
              ]}
            />
            <View style={styles.editorMetaRow}>
              <Text style={[styles.charCount, { color: tokens.textSecondary }]}>
                {draftSummary.length}/{PREFERENCE_MAX_LENGTH}
              </Text>
              {preferenceError ? (
                <Text style={[styles.errorText, { color: tokens.textAccent }]}>
                  {preferenceError}
                </Text>
              ) : null}
            </View>
            <View style={styles.editorActions}>
              <Pressable
                onPress={() => {
                  setEditorOpen(false);
                  setEditingId(null);
                }}
                style={[styles.cancelBtn, { borderColor: tokens.l1Border }]}
              >
                <Text style={[styles.cancelBtnText, { color: tokens.textSecondary }]}>
                  取消
                </Text>
              </Pressable>
              <Pressable onPress={handleSave} style={styles.saveBtnWrap}>
                <LinearGradient
                  colors={tokens.ctaGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.saveBtn}
                >
                  <Text style={styles.saveBtnText}>{saving ? '保存中…' : '保存'}</Text>
                </LinearGradient>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Preference list (Surface L1) */}
        <View style={styles.list}>
          {filtered.length === 0 ? (
            <GlassSurface level="L1" contentStyle={styles.emptyCard}>
              <Text style={[styles.emptyText, { color: tokens.textSecondary }]}>
                这个分类下还没有记录，点右上角「+ 新增」写下你的小习惯吧。
              </Text>
            </GlassSurface>
          ) : (
            filtered.map((item) => (
              <GlassSurface key={item.id} level="L1" contentStyle={styles.prefCard}>
                <View style={styles.prefTop}>
                  <View style={[styles.tagChip, { borderColor: tokens.l1Border }]}>
                    <Text style={[styles.tagText, { color: tokens.textAccent }]}>
                      {PREFERENCE_CATEGORY_LABELS[item.category]}
                    </Text>
                  </View>
                  <View style={styles.prefActions}>
                    <Pressable onPress={() => openEditEditor(item)} hitSlop={8}>
                      <Text style={[styles.actionLink, { color: tokens.textAccent }]}>
                        编辑
                      </Text>
                    </Pressable>
                    <Pressable onPress={() => deletePreference(item.id)} hitSlop={8}>
                      <Text style={[styles.actionLink, { color: tokens.textSecondary }]}>
                        删除
                      </Text>
                    </Pressable>
                  </View>
                </View>
                <Text style={[styles.prefText, { color: tokens.textPrimary }]}>
                  {item.summary}
                </Text>
              </GlassSurface>
            ))
          )}
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 48,
    gap: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backRow: { paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  shortcutPill: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  shortcutText: { fontSize: 12, fontWeight: '600' },
  heading: { fontSize: 24, fontWeight: '700' },
  subheading: { fontSize: 13, marginTop: -6 },
  evalCard: { padding: 18, gap: 10 },
  evalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  statePill: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  statePillText: { fontSize: 11, fontWeight: '600' },
  evalBody: { fontSize: 13, lineHeight: 20 },
  evalFoot: { fontSize: 11, lineHeight: 16 },
  prefHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  addPill: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  addPillText: { fontSize: 12, fontWeight: '700' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterChip: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  filterText: { fontSize: 12, fontWeight: '600' },
  editorCard: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 10,
  },
  editorTitle: { fontSize: 14, fontWeight: '700' },
  editorInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    lineHeight: 19,
    minHeight: 74,
    textAlignVertical: 'top',
  },
  editorMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  charCount: { fontSize: 11 },
  errorText: { fontSize: 12, flex: 1, textAlign: 'right' },
  editorActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  cancelBtn: {
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: { fontSize: 13, fontWeight: '600' },
  saveBtnWrap: { height: 36, borderRadius: 18, overflow: 'hidden' },
  saveBtn: {
    flex: 1,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { color: '#260F00', fontSize: 13, fontWeight: '700' },
  list: { gap: 10 },
  emptyCard: { padding: 18 },
  emptyText: { fontSize: 13, textAlign: 'center' },
  prefCard: { padding: 16, gap: 8 },
  prefTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tagChip: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  tagText: { fontSize: 11, fontWeight: '600' },
  prefActions: { flexDirection: 'row', gap: 14 },
  actionLink: { fontSize: 12, fontWeight: '600' },
  prefText: { fontSize: 14, lineHeight: 20 },
  gateWrap: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    gap: 12,
  },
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
