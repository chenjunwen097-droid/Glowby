import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import type { RoomAtmosphere } from '../contracts/api';
import { ROOM_ATMOSPHERES, ROOM_ATMOSPHERE_ORDER } from '../room/roomConfig';
import { useThemeTokens } from '../theme';
import { GlassSurface } from './GlassSurface';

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
              <Text style={[styles.title, { color: tokens.textPrimary }]}>切换房间氛围</Text>
              <Pressable onPress={onClose} style={styles.closeBtn}>
                <Text style={[styles.closeText, { color: tokens.textSecondary }]}>完成</Text>
              </Pressable>
            </View>
            <Text style={[styles.subtitle, { color: tokens.textSecondary }]}>
              静态阴影与窗景光影将随氛围同步刷新一次（平时保持低功耗静止）
            </Text>

            <View style={styles.list}>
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
                      styles.row,
                      {
                        borderColor: active ? tokens.textAccent : tokens.l1Border,
                        backgroundColor: active ? tokens.tabBarActiveBg : 'transparent',
                      },
                    ]}
                  >
                    <View style={[styles.swatch, { backgroundColor: preset.swatchHex }]} />
                    <View style={styles.rowText}>
                      <Text style={[styles.rowTitle, { color: tokens.textPrimary }]}>
                        {preset.label}
                      </Text>
                      <Text style={[styles.rowDesc, { color: tokens.textSecondary }]}>
                        {preset.description}
                      </Text>
                    </View>
                    {active ? (
                      <Text style={[styles.activeTag, { color: tokens.textAccent }]}>当前</Text>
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
    gap: 10,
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
  closeBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  closeText: {
    fontSize: 14,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 17,
  },
  list: {
    gap: 8,
    marginTop: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  swatch: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  rowText: {
    flexShrink: 1,
    flexGrow: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  rowDesc: {
    fontSize: 12,
  },
  activeTag: {
    fontSize: 12,
    fontWeight: '700',
  },
});
