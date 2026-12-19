import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft } from 'lucide-react-native';
import {
  DarkroomPrintSheet,
  LocalDemoBanner,
  PolaroidDetailSheet,
  PrimaryButton,
  RoomAtmosphereSheet,
} from '../src/components';
import RoomScene3DDom from '../src/components/RoomScene3DDom';
import { useAuth, useRoom } from '../src/providers';
import type { BridgeGlbMessage, RoomActionKind } from '../src/room/bridgeProtocol';
import { loadRoomAssetsForBridge } from '../src/room/loadRoomAssets';
import { ROOM_BACKDROP_SOURCES } from '../src/room/roomAssets';
import {
  ROOM_ATMOSPHERES,
  ROOM_CAMERA_STATIONS,
  type RoomStationId,
} from '../src/room/roomConfig';
import {
  ROOM_PHOTO_WALL_LIMIT,
  createRoomLifecycleController,
  formatSlotTag,
} from '../src/state/room';

export default function ImmersiveRoomScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { tier, requestAccess } = useAuth();
  const {
    snapshot,
    warmPulseToken,
    enterRoom,
    leaveRoom,
    setAtmosphere,
    triggerWarmLamp,
    addDarkroomPrint,
    removeWallPrint,
    updatePrintNote,
  } = useRoom();

  const [stationId, setStationId] = useState<RoomStationId>('overview');
  const [glbMessages, setGlbMessages] = useState<BridgeGlbMessage[]>([]);
  const [skyBokehUri, setSkyBokehUri] = useState<string | null>(null);
  const [treesDofUri, setTreesDofUri] = useState<string | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneError, setSceneError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [atmoSheetOpen, setAtmoSheetOpen] = useState(false);
  const [darkroomOpen, setDarkroomOpen] = useState(false);
  const [activeSlotIndex, setActiveSlotIndex] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2200);
  }, []);

  // Load GLB chunks + dual-layer DoF window textures via Expo FileSystem Bridge
  useEffect(() => {
    let active = true;
    loadRoomAssetsForBridge(`room-${Date.now()}`)
      .then((loaded) => {
        if (!active) return;
        setGlbMessages(loaded.glbMessages);
        setSkyBokehUri(loaded.skyBokehUri);
        setTreesDofUri(loaded.treesDofUri);
      })
      .catch((err) => {
        if (!active) return;
        setSceneError(err instanceof Error ? err.message : '房间资源加载失败');
      });
    return () => {
      active = false;
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Strict lifecycle controller: immediate pause + single leaveRoom() + idempotent dispose()
  const lifecycleRef = useRef<ReturnType<typeof createRoomLifecycleController> | null>(null);
  if (!lifecycleRef.current) {
    lifecycleRef.current = createRoomLifecycleController({
      initialAppState: AppState.currentState ?? 'active',
      onPause: () => setPaused(true),
      onResume: () => {
        setPaused(false);
        enterRoom();
      },
      onLeaveRoom: () => leaveRoom(),
      onDispose: () => {
        // RoomScene3DDom disposes WebGL resources directly inside its unmount cleanup.
      },
    });
  }

  useFocusEffect(
    useCallback(() => {
      lifecycleRef.current?.onFocus();
      return () => {
        lifecycleRef.current?.onBlur();
      };
    }, []),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      lifecycleRef.current?.onAppStateChange(nextState);
    });
    return () => {
      sub.remove();
      lifecycleRef.current?.dispose();
    };
  }, []);

  const handleOpenDarkroom = useCallback(() => {
    const decision = requestAccess('room_darkroom_print', '/room');
    if (decision.outcome !== 'allow') return;
    setDarkroomOpen(true);
  }, [requestAccess]);

  const handleNodeAction = useCallback(
    (action: RoomActionKind, slotIndex?: number, nextStationId?: RoomStationId) => {
      switch (action) {
        case 'warm_lamp':
          triggerWarmLamp();
          showToast('轻触暖灯，一束 2400K 暖意已点亮');
          break;
        case 'open_darkroom':
          handleOpenDarkroom();
          break;
        case 'flip_polaroid': {
          if (!slotIndex) break;
          const found = snapshot.prints.find((p) => p.slotIndex === slotIndex) ?? null;
          if (found) {
            setActiveSlotIndex(found.slotIndex);
          } else {
            showToast(`#${formatSlotTag(slotIndex)} 空夹位，点「暗房冲印」挂上新照片`);
          }
          break;
        }
        case 'open_mamai': {
          const decision = requestAccess('mamai_chat', '/mamai');
          if (decision.outcome === 'allow') {
            router.push('/mamai' as never);
          }
          break;
        }
        case 'cycle_atmosphere':
          setAtmoSheetOpen(true);
          break;
        case 'focus_station':
          if (nextStationId) {
            setStationId(nextStationId);
            const target = ROOM_CAMERA_STATIONS.find((s) => s.id === nextStationId);
            if (target) showToast(`已切换至「${target.label}」机位`);
          }
          break;
        case 'exit_room':
          router.back();
          break;
      }
    },
    [triggerWarmLamp, handleOpenDarkroom, snapshot.prints, requestAccess, router, showToast],
  );

  const activePrint =
    activeSlotIndex !== null
      ? snapshot.prints.find((p) => p.slotIndex === activeSlotIndex) ?? null
      : null;

  const currentAtmo = ROOM_ATMOSPHERES[snapshot.atmosphere];
  const copresenceLabel =
    tier !== 'paired'
      ? '本地漫游预览'
      : snapshot.partnerInRoom
        ? 'TA 也在这里'
        : '同在状态待同步';

  return (
    <View style={styles.root}>
      {/* Immediate atmosphere backdrop to avoid black flash while WebGL2/GLB loads */}
      <Image
        source={ROOM_BACKDROP_SOURCES[snapshot.atmosphere]}
        style={styles.backdrop}
        resizeMode="cover"
      />

      {glbMessages.length > 0 && !sceneError ? (
        <View style={StyleSheet.absoluteFill}>
          <RoomScene3DDom
            dom={{
              matchContents: false,
              scrollEnabled: false,
              style: { flex: 1, backgroundColor: 'transparent' },
            }}
            glbMessages={glbMessages}
            skyBokehUri={skyBokehUri}
            treesDofUri={treesDofUri}
            atmosphere={snapshot.atmosphere}
            stationId={stationId}
            paused={paused}
            warmPulseToken={warmPulseToken}
            prints={snapshot.prints}
            activeSlotIndex={activeSlotIndex}
            onNodeAction={handleNodeAction}
            onReady={() => setSceneReady(true)}
            onError={(msg) => setSceneError(msg)}
          />
        </View>
      ) : null}

      {!sceneReady && !sceneError ? (
        <View pointerEvents="none" style={styles.loadingOverlay}>
          <ActivityIndicator color="#F3D39C" />
          <Text style={styles.loadingText}>正在推开 2400K 暖灯书房…</Text>
        </View>
      ) : null}

      {sceneError ? (
        <View style={styles.errorCard}>
          <Text style={styles.errorTitle}>3D 房间暂未加载完成</Text>
          <Text style={styles.errorDesc}>{sceneError}</Text>
          <PrimaryButton compact label="返回探索" onPress={() => router.back()} />
        </View>
      ) : null}

      {/* Top HUD */}
      <View style={[styles.topBar, { top: Math.max(insets.top, 12) + 4 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="退出房间"
          onPress={() => router.back()}
          style={[styles.glassPill, styles.glassPillRow]}
        >
          <ArrowLeft size={13} color="#FFF9EE" strokeWidth={2.2} />
          <Text style={styles.pillText}>退出</Text>
        </Pressable>

        <View style={styles.presencePill}>
          <View
            style={[
              styles.presenceDot,
              {
                backgroundColor: snapshot.partnerInRoom ? '#FFB067' : 'rgba(243,211,156,0.55)',
              },
            ]}
          />
          <Text style={styles.pillText}>{copresenceLabel}</Text>
        </View>

        <Pressable onPress={() => setAtmoSheetOpen(true)} style={styles.glassPill}>
          <Text style={styles.pillAccent}>{currentAtmo.label}</Text>
        </Pressable>
      </View>

      {/* Secondary action row: photo wall counter + darkroom trigger */}
      <View style={[styles.actionBar, { top: Math.max(insets.top, 12) + 46 }]}>
        <Pressable onPress={() => setStationId('photo_wall')} style={styles.glassPill}>
          <Text style={styles.pillText}>
            照片墙 {snapshot.prints.length}/{ROOM_PHOTO_WALL_LIMIT}
          </Text>
        </Pressable>
        <Pressable onPress={handleOpenDarkroom} style={styles.amberPill}>
          <Text style={styles.amberPillText}>暗房冲印</Text>
        </Pressable>
      </View>

      <LocalDemoBanner
        subject="沉浸房间"
        style={[styles.demoBanner, { top: Math.max(insets.top, 12) + 88 }]}
      />

      {toast ? (
        <View style={[styles.toast, { bottom: Math.max(insets.bottom, 12) + 64 }]}>
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}

      {/* Bottom 7-station pills (+ Overview 3/4) */}
      <View style={[styles.stationDock, { bottom: Math.max(insets.bottom, 12) + 8 }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.stationScroll}
        >
          {ROOM_CAMERA_STATIONS.map((station) => {
            const active = station.id === stationId;
            return (
              <Pressable
                key={station.id}
                onPress={() => setStationId(station.id)}
                style={[styles.stationPill, active && styles.stationPillActive]}
              >
                <Text style={[styles.stationText, active && styles.stationTextActive]}>
                  {station.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <RoomAtmosphereSheet
        visible={atmoSheetOpen}
        current={snapshot.atmosphere}
        onSelect={setAtmosphere}
        onClose={() => setAtmoSheetOpen(false)}
      />

      <DarkroomPrintSheet
        visible={darkroomOpen}
        prints={snapshot.prints}
        onClose={() => setDarkroomOpen(false)}
        onSubmit={(input) => {
          const res = addDarkroomPrint(input);
          if (res.status === 'added') {
            showToast(`已冲印上墙 · 槽位 #${formatSlotTag(res.print.slotIndex)}`);
          } else if (res.status === 'replaced') {
            showToast(`已替换槽位 #${formatSlotTag(res.print.slotIndex)}，原回忆未删`);
          }
          return res;
        }}
        onRemoveSlot={(slotIndex) => {
          removeWallPrint(slotIndex);
          showToast(`已取下 #${formatSlotTag(slotIndex)}，原回忆/聊天照片保留`);
        }}
      />

      <PolaroidDetailSheet
        print={activePrint}
        onClose={() => setActiveSlotIndex(null)}
        onSaveNote={(slotIndex, note) => {
          const decision = requestAccess('room_darkroom_print', '/room');
          if (decision.outcome !== 'allow') return;
          updatePrintNote(slotIndex, note);
          setActiveSlotIndex(null);
          showToast(`已更新 #${formatSlotTag(slotIndex)} 背面手记`);
        }}
        onRemove={(slotIndex) => {
          const decision = requestAccess('room_darkroom_print', '/room');
          if (decision.outcome !== 'allow') return;
          removeWallPrint(slotIndex);
          setActiveSlotIndex(null);
          showToast(`已从照片墙取下 #${formatSlotTag(slotIndex)}，原照片保留`);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0C0907',
  },
  // Explicit 100% sizing: absoluteFill Image renders at intrinsic
  // asset size on Web instead of filling the screen.
  backdrop: { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' },
  loadingOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '44%',
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    color: '#F3D39C',
    fontSize: 13,
    fontWeight: '600',
  },
  errorCard: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: '36%',
    backgroundColor: 'rgba(28, 19, 12, 0.94)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(243, 211, 156, 0.28)',
    padding: 20,
    gap: 10,
    alignItems: 'center',
  },
  errorTitle: { color: '#FFF9EE', fontSize: 16, fontWeight: '700' },
  errorDesc: { color: 'rgba(228,212,199,0.78)', fontSize: 12, textAlign: 'center' },
  topBar: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  actionBar: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  demoBanner: {
    position: 'absolute',
    left: 14,
    right: 14,
  },
  glassPillRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  glassPill: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: 'rgba(24, 17, 12, 0.84)',
    borderWidth: 1,
    borderColor: 'rgba(243, 211, 156, 0.24)',
  },
  presencePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: 'rgba(24, 17, 12, 0.84)',
    borderWidth: 1,
    borderColor: 'rgba(243, 211, 156, 0.24)',
  },
  presenceDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  pillText: {
    color: '#FFF9EE',
    fontSize: 12,
    fontWeight: '600',
  },
  pillAccent: {
    color: '#F3D39C',
    fontSize: 12,
    fontWeight: '700',
  },
  amberPill: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
    backgroundColor: 'rgba(245, 158, 45, 0.90)',
  },
  amberPillText: {
    color: '#260F00',
    fontSize: 12,
    fontWeight: '700',
  },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
    backgroundColor: 'rgba(28, 19, 12, 0.94)',
    borderWidth: 1,
    borderColor: '#F59E2D',
  },
  toastText: {
    color: '#F3D39C',
    fontSize: 12,
    fontWeight: '600',
  },
  stationDock: {
    position: 'absolute',
    left: 12,
    right: 12,
    borderRadius: 20,
    backgroundColor: 'rgba(24, 17, 12, 0.86)',
    borderWidth: 1,
    borderColor: 'rgba(243, 211, 156, 0.20)',
    paddingVertical: 6,
  },
  stationScroll: {
    paddingHorizontal: 8,
    gap: 6,
  },
  stationPill: {
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  stationPillActive: {
    backgroundColor: 'rgba(245, 158, 45, 0.24)',
    borderColor: '#F59E2D',
  },
  stationText: {
    color: 'rgba(255, 249, 238, 0.78)',
    fontSize: 12,
    fontWeight: '600',
  },
  stationTextActive: {
    color: '#F3D39C',
  },
});
