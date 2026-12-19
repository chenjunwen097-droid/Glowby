import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { GlassSurface, Screen } from '../../src/components';
import { useAuth } from '../../src/providers';
import { useThemeTokens } from '../../src/theme';

export default function DollConnectScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { tier, requestAccess } = useAuth();
  const [reserved, setReserved] = useState(false);

  const handleReserve = () => {
    const decision = requestAccess('doll_connect', '/doll/connect');
    if (decision.outcome === 'redirect_login') {
      return;
    }
    setReserved(true);
  };

  return (
    <Screen safeAreaBottom>
      <View style={styles.container}>
        <Pressable onPress={() => router.back()} style={styles.backRow}>
          <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
        </Pressable>

        <Text style={[styles.heading, { color: tokens.textPrimary }]}>连接玩偶</Text>
        <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
          V1 纯软件先行 · 实体硬件预留入口
        </Text>

        <GlassSurface level="L2" contentStyle={styles.card}>
          <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>
            {reserved ? '已登记本机预留状态' : '实体玩偶暂未开启配网'}
          </Text>
          <Text style={[styles.body, { color: tokens.textSecondary }]}>
            当前版本完整运行纯软件玩偶灯语同步（8 态灯语、守夜模式、亮度与想念脉动），预留未来实体玩偶配网能力，且不与情感胶囊产生任何联动。
          </Text>

          <Pressable onPress={handleReserve} style={styles.ctaWrap}>
            <LinearGradient
              colors={tokens.ctaGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.ctaBtn}
            >
              <Text style={styles.ctaText}>
                {reserved
                  ? tier === 'paired'
                    ? '已记录预留绑定'
                    : '已暂存本机'
                  : '预留绑定我的玩偶'}
              </Text>
            </LinearGradient>
          </Pressable>
        </GlassSurface>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20, paddingTop: 14, gap: 14 },
  backRow: { alignSelf: 'flex-start', paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  heading: { fontSize: 26, fontWeight: '700' },
  subheading: { fontSize: 13, marginTop: -6 },
  card: { padding: 20, gap: 14 },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  body: { fontSize: 13, lineHeight: 21 },
  ctaWrap: { height: 48, borderRadius: 24, overflow: 'hidden', marginTop: 4 },
  ctaBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#260F00', fontSize: 15, fontWeight: '700' },
});
