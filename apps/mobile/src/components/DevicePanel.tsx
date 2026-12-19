import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../providers/AuthProvider';
import { useDevice } from '../providers/DeviceProvider';
import { useThemeTokens } from '../theme';
import { GlassSurface } from './GlassSurface';

/**
 * Simple conflict-voice device entry (UI polish deferred).
 * Embedded at the bottom of the home tab and on /doll/connect.
 */
export function DevicePanel() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { user } = useAuth();
  const {
    binding,
    deviceStatus,
    connectionStatus,
    sessionMode,
    deviceError,
    pause,
    canPause,
    pauseDisabledReason,
    alerts,
    pressPause,
    setRecording: sendRecording,
    dismissAlert,
    refreshDevice,
  } = useDevice();
  const hasSession = sessionMode !== 'none';
  const [recording, setRecording] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (hasSession) {
      void refreshDevice();
    }
  }, [hasSession, refreshDevice]);

  const onToggleRecording = async () => {
    setNotice(null);
    const target = !recording;
    const ok = await sendRecording(target);
    if (ok) {
      setRecording(target);
    } else {
      setNotice('录音抑制指令未送达');
    }
  };

  return (
    <View style={styles.sectionBlock}>
      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: tokens.textPrimary }]}>冲突语音节点</Text>
        {hasSession ? (
          <Pressable onPress={() => void refreshDevice()}>
            <Text style={[styles.link, { color: tokens.textAccent }]}>刷新</Text>
          </Pressable>
        ) : null}
      </View>

      {hasSession && binding ? (
        <GlassSurface level="L2" contentStyle={styles.card}>
          <Text style={[styles.title, { color: tokens.textPrimary }]}>
            {binding.deviceId} · 槽位 {binding.slot}
          </Text>
          <Text style={[styles.meta, { color: tokens.textSecondary }]}>
            设备{deviceStatus === 'online' ? '在线' : '离线'} · {connectionStatus} · 呼吸引导
            {pause.breathing ? '中' : '未开启'}
            {sessionMode === 'guest' ? ' · 访客调试会话' : ''}
          </Text>

          <Pressable
            onPress={() => void pressPause()}
            disabled={!canPause || pause.pending}
            style={[styles.btn, (!canPause || pause.pending) && styles.disabled]}
          >
            <Text style={[styles.btnText, { color: tokens.textPrimary }]}>
              {pause.pending
                ? '等待设备确认…'
                : pause.breathing
                  ? '停止呼吸引导'
                  : '开始呼吸引导'}
            </Text>
          </Pressable>
          {pause.notice || pauseDisabledReason ? (
            <Text style={[styles.meta, { color: tokens.textSecondary }]}>
              {pause.notice ?? pauseDisabledReason}
            </Text>
          ) : null}

          <Pressable onPress={() => void onToggleRecording()} style={styles.btn}>
            <Text style={[styles.btnText, { color: tokens.textPrimary }]}>
              {recording ? '关闭录音抑制' : '开启录音抑制'}
            </Text>
          </Pressable>
          {notice ? <Text style={[styles.error, { color: tokens.danger }]}>{notice}</Text> : null}
          {deviceError ? (
            <Text style={[styles.error, { color: tokens.danger }]}>{deviceError}</Text>
          ) : null}

          <Text style={[styles.title, { color: tokens.textPrimary }]}>
            冲突预警（{alerts.length}）
          </Text>
          {alerts.slice(0, 5).map((alert) => (
            <View key={alert.id} style={styles.alertRow}>
              <Text style={[styles.meta, { color: tokens.textPrimary }]}>
                较大声的对话 · 槽位 {alert.slot}
              </Text>
              <Pressable onPress={() => void dismissAlert(alert.id)}>
                <Text style={[styles.link, { color: tokens.textAccent }]}>知道了</Text>
              </Pressable>
            </View>
          ))}
          {alerts.length === 0 ? (
            <Text style={[styles.meta, { color: tokens.textSecondary }]}>暂无预警</Text>
          ) : null}
        </GlassSurface>
      ) : (
        <GlassSurface level="L2" contentStyle={styles.card}>
          <Text style={[styles.title, { color: tokens.textPrimary }]}>
            {user
              ? hasSession
                ? '正在读取冲突语音节点…'
                : '当前账号暂未绑定冲突语音节点'
              : '访客调试：未找到已绑定节点'}
          </Text>
          <Text style={[styles.meta, { color: tokens.textSecondary }]}>
            {user
              ? '此入口已接入后端 /api/v1/doll/*，绑定设备后可直接控制呼吸引导、录音抑制并接收预警。'
              : '无需登录即可调试。请确认后端已开启 DOLL_GUEST_DEBUG，且数据库中已有绑定节点；然后点右上角刷新。'}
          </Text>
          {deviceError ? (
            <Text style={[styles.error, { color: tokens.danger }]}>
              读取失败：{deviceError}
            </Text>
          ) : null}
          {connectionStatus === 'connecting' || connectionStatus === 'reconnecting' ? (
            <Text style={[styles.meta, { color: tokens.textSecondary }]}>
              实时通道{connectionStatus === 'connecting' ? '连接中' : '重连中'}…
            </Text>
          ) : null}
          {hasSession ? null : (
            <Pressable
              onPress={() => router.push('/(auth)/login' as never)}
              style={styles.btn}
            >
              <Text style={[styles.btnText, { color: tokens.textPrimary }]}>去登录</Text>
            </Pressable>
          )}
        </GlassSurface>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionBlock: { gap: 10 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  link: { fontSize: 13, fontWeight: '600' },
  card: { padding: 16, gap: 10 },
  title: { fontSize: 15, fontWeight: '700' },
  meta: { fontSize: 12, lineHeight: 18 },
  btn: {
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { fontSize: 14, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  error: { fontSize: 12 },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(128,128,128,0.35)',
    paddingTop: 8,
  },
});
