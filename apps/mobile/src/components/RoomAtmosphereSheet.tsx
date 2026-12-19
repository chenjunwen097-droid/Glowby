import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Check, X } from 'lucide-react-native';
import type { RoomAtmosphere } from '../contracts/api';
import { ROOM_ATMOSPHERES, ROOM_ATMOSPHERE_ORDER } from '../room/roomConfig';
import { useThemeTokens } from '../theme';
import { IconButton } from './Buttons';
import { GlassSurface } from './GlassSurface';

const ATMOSPHERE_TIME_HINTS: Record<RoomAtmosphere, string> = {
  morning_glow: '06:00–10:59 · 晨光斜照',
  sunny_afternoon: '11:00–16:59 · 蓝天流云',
  sunset_blush: '17:00–19:59 · 玫瑰暮色',
  warm_lamp: '20:00–05:59 · 琥珀守候',
  rainy_night: '专属情绪 · 细雨微凉',
};

export interface RoomAtmosphereSheetProps {
  visible: boolean;
  current: RoomAtmosphere;
  onSelect: (atmosphere: RoomAtmosphere) => void;
  onClose: () => void;
}

export function RoomAtmosphereSheet({
  visible,
  current,
  onSelect,
  onClose,
}: RoomAtmosphereSheetProps) {
  const tokens = useThemeTokens();

  if (!visible) return null;

  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheetWrap} onPress={() => {}}>
          <GlassSurface level="L2" opaque borderRadius={24} contentStyle={styles.content}>
            <View style={styles.header}>
              <View style={styles.headerText}>
                <Text style={[styles.title, { color: tokens.textPrimary }]}>窗景氛围与房间偏好</Text>
                <Text style={[styles.subtitle, { color: tokens.textSecondary }]}>
                  切换后双人房间天色同步；静态光影按需刷新一次
                </Text>
              </View>
              <IconButton icon={X} label="关闭" size={32} onPress={onClose} />
            </View>

            <View style={styles.grid}>
              {ROOM_ATMOSPHERE_ORDER.map((id) => {
                const preset = ROOM_ATMOSPHERES[id];
                const active = id === current;
                return (
                  <Pressable
                    key={id}
                    onPress={() => {
                      onSelect(id);
                      onClose();
                    }}
                    style={[
                      styles.card,
                      {
                        borderColor: active ? tokens.textAccent : tokens.l1Border,
                        backgroundColor: active ? tokens.tabBarActiveBg : tokens.surfaceL1Bg,
                      },
                    ]}
                  >
                    <View style={styles.cardText}>
                      <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>
                        {preset.label}
                      </Text>
                      <Text style={[styles.cardDesc, { color: tokens.textSecondary }]}>
                        {ATMOSPHERE_TIME_HINTS[id]}
                      </Text>
                    </View>
                    {active ? (
                      <Check size={16} color={tokens.textAccent} strokeWidth={2.4} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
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
    backgroundColor: 'rgba(10,6,3,0.58)',
    paddingHorizontal: 12,
    paddingBottom: 16,
  },
  sheetWrap: {
    width: '100%',
  },
  content: {
    padding: 18,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerText: {
    flex: 1,
    gap: 4,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 17,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  card: {
    width: '48%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 8,
  },
  cardText: {
    flex: 1,
    gap: 4,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  cardDesc: {
    fontSize: 11,
    lineHeight: 15,
  },
});
