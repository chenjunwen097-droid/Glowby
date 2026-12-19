import { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Check, X } from 'lucide-react-native';
import { useThemeTokens } from '../theme';
import { IconButton, PrimaryButton } from './Buttons';
import { GlassSurface } from './GlassSurface';

export const PRIVACY_TERMS_TITLE = '《隐私保护与沟通守护条款》';

export const PRIVACY_TERMS_SECTIONS: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: '1. 轻度沟通守护感知',
    body: '完成伴侣配对后，麦麦每 5 轮授权对话轻度感知情绪升温或摩擦，结果仅私密推送给你及「矛盾复盘」；绝不回溯开启前的历史聊天。',
  },
  {
    title: '2. 语音语气隐式感知',
    body: '仅在你于麦麦对话或双边调解室发送语音时隐式参考声学语气，绝不向伴侣界面展示任何情绪标签，也不影响语音转文字。',
  },
  {
    title: '3. 高风险安全表达严格隔离',
    body: '若出现高风险安全表达，系统仅向当事人本人的麦麦会话推送安全支持卡，绝不通知伴侣、绝不写入共享记忆、绝不触发双边冲突悬浮窗。',
  },
  {
    title: '4. 不站队、不打分原则',
    body: '麦麦不会给出亲密度百分比、健康度评分或量化打分，仅提供克制的离散沟通状态参考与表达建议。',
  },
  {
    title: '5. 撤回与管理权',
    body: '你可以随时在「我的 → 麦麦守护与偏好」中暂停沟通守护或关闭语音语气感知；关闭后立即生效，仅展示中性变更提示。',
  },
];

export interface PrivacyConsentRowProps {
  accepted: boolean;
  onToggle: (next: boolean) => void;
  disabled?: boolean;
}

/**
 * Mandatory Privacy & Communication Guard consent checkbox row + opaque terms modal.
 */
export function PrivacyConsentRow({
  accepted,
  onToggle,
  disabled = false,
}: PrivacyConsentRowProps) {
  const tokens = useThemeTokens();
  const [modalVisible, setModalVisible] = useState(false);

  return (
    <>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: accepted, disabled }}
          accessibilityLabel="我已阅读并同意隐私保护与沟通守护条款"
          disabled={disabled}
          onPress={() => onToggle(!accepted)}
          style={[
            styles.checkbox,
            {
              borderColor: accepted ? tokens.textAccent : tokens.l1Border,
              backgroundColor: accepted ? tokens.textAccent : tokens.surfaceL1Bg,
            },
          ]}
        >
          {accepted ? <Check size={13} color={tokens.ctaText} strokeWidth={3} /> : null}
        </Pressable>

        <Text style={[styles.text, { color: tokens.textSecondary }]}>
          我已阅读并同意
          <Text
            accessibilityRole="link"
            onPress={() => setModalVisible(true)}
            style={[styles.link, { color: tokens.textAccent }]}
          >
            {PRIVACY_TERMS_TITLE}
          </Text>
          ，授权开启沟通守护与语音语气隐式感知
        </Text>
      </View>

      <Modal
        transparent
        animationType="fade"
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.backdrop}>
          <Pressable
            accessibilityLabel="关闭条款弹窗背景"
            onPress={() => setModalVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.modalWrap}>
            <GlassSurface
              level="L2"
              opaque
              borderRadius={24}
              contentStyle={styles.modalCard}
            >
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, { color: tokens.textPrimary }]}>
                  隐私保护与沟通守护条款
                </Text>
                <IconButton
                  icon={X}
                  label="关闭条款"
                  size={30}
                  onPress={() => setModalVisible(false)}
                />
              </View>

              <ScrollView
                style={styles.modalScroll}
                contentContainerStyle={styles.modalScrollContent}
                showsVerticalScrollIndicator={false}
              >
                <Text style={[styles.lead, { color: tokens.textSecondary }]}>
                  Glowby 尊重你的隐私边界。登录或注册前，请先确认并同意以下条款：
                </Text>
                {PRIVACY_TERMS_SECTIONS.map((sec) => (
                  <View key={sec.title} style={styles.section}>
                    <Text style={[styles.secTitle, { color: tokens.textPrimary }]}>
                      {sec.title}
                    </Text>
                    <Text style={[styles.secBody, { color: tokens.textSecondary }]}>
                      {sec.body}
                    </Text>
                  </View>
                ))}
              </ScrollView>

              <PrimaryButton
                label="我已阅读并同意"
                onPress={() => {
                  onToggle(true);
                  setModalVisible(false);
                }}
              />
            </GlassSurface>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 2,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  text: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
  },
  link: {
    fontWeight: '600',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,6,3,0.68)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  modalWrap: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '82%',
  },
  modalCard: {
    padding: 20,
    gap: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    flex: 1,
  },
  modalScroll: {
    maxHeight: 340,
  },
  modalScrollContent: {
    gap: 12,
    paddingBottom: 6,
  },
  lead: {
    fontSize: 13,
    lineHeight: 19,
  },
  section: {
    gap: 4,
  },
  secTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  secBody: {
    fontSize: 12,
    lineHeight: 18,
  },
});
