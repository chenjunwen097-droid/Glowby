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
import { ArrowLeft, Film, MessageCircle, Scan } from 'lucide-react-native';
import {
  DarkroomPrintSheet,
  LocalDemoBanner,
  PolaroidDetailSheet,
  PrimaryButton,
  RoomAtmosphereSheet,
} from '../src/components';
import RoomScene3DDom from '../src/components/RoomScene3DDom';
import { useAuth, useRoom } from '../src/providers';
import type { RoomActionKind } from '../src/room/bridgeProtocol';
import { createRoomGlbPullReader } from '../src/room/loadRoomAssets';
import { ROOM_OVERVIEW_COVER } from '../src/room/roomAssets';
import {
  ROOM_ATMOSPHERES,
  ROOM_STATION_ORDER,
  ROOM_STATIONS,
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

  const [stationId, setStationId] = useState<RoomStationId>('center');
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneReloadToken, setSceneReloadToken] = useState(0);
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

  // Pull-based model bridge: the scene requests model chunks once it
  // mounts, so host re-renders never re-serialize the model and station
  // switches never rebuild the renderer.
  const glbReaderRef = useRef<ReturnType<typeof createRoomGlbPullReader> | null>(null);
  if (!glbReaderRef.current) {
    glbReaderRef.current = createRoomGlbPullReader();
  }
  useEffect(() => {
    const reader = glbReaderRef.current;
    return () => {
      reader?.dispose();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleSceneError = useCallback((msg: string) => {
    setSceneReady(false);
    setSceneError(msg);
  }, []);

  const handleSceneRetry = useCallback(() => {
    setSceneError(null);
    setSceneReloadToken((n) => n + 1);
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

  const openMamai = useCallback(() => {
    const decision = requestAccess('mamai_chat', '/mamai');
    if (decision.outcome === 'allow') {
      router.push('/mamai' as never);
    }
  }, [requestAccess, router]);

  const handleNodeAction = useCallback(
    (action: RoomActionKind, slotIndex?: number, nextStationId?: RoomStationId) => {
      // First tap from another station glides closer; the warm lamp answers
      // immediately wherever you stand. Tapping again on arrival triggers.
      if (nextStationId && nextStationId !== stationId) {
        setStationId(nextStationId);
        if (action !== 'warm_lamp') {
          showToast(`走近「${ROOM_STATIONS[nextStationId].label}」`);
          return;
        }
      }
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
        case 'open_mamai':
          openMamai();
          break;
        case 'cycle_atmosphere':
          setAtmoSheetOpen(true);
          break;
        case 'focus_station':
          if (nextStationId) {
            setStationId(nextStationId);
          }
          break;
        case 'exit_room':
          router.back();
          break;
      }
    },
    [
      stationId,
      triggerWarmLamp,
      handleOpenDarkroom,
      snapshot.prints,
      openMamai,
      router,
      showToast,
    ],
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
        ? 'TA 也在这间房里'
        : currentAtmo.label;
  const stationMeta = ROOM_STATIONS[stationId];

  return (
    <View style={styles.root}>
      {/* Loading panorama: the full room cover shown uncropped (contain)
          over a blurred fill of itself, so the portrait screen never
          crops the sofa/bed out of the frame while the GLB loads. */}
      {!sceneReady ? (
        <View pointerEvents="none" style={styles.panoramaLayer}>
          <Image
            source={ROOM_OVERVIEW_COVER}
            style={styles.panoramaFill}
            resizeMode="cover"
            blurRadius={28}
          />
          <View style={styles.panoramaShade} />
          <Image
            source={ROOM_OVERVIEW_COVER}
            style={styles.panorama}
            resizeMode="contain"
          />
        </View>
      ) : null}

      <View style={StyleSheet.absoluteFill}>
        <RoomScene3DDom
          dom={{
            matchContents: false,
            scrollEnabled: false,
            style: { flex: 1, backgroundColor: 'transparent' },
          }}
          onInitGlbRead={glbReaderRef.current.initNativeGlbRead}
          onReadGlbChunk={glbReaderRef.current.readNativeGlbChunk}
          reloadToken={sceneReloadToken}
          atmosphere={snapshot.atmosphere}
          stationId={stationId}
          paused={paused}
          warmPulseToken={warmPulseToken}
          partnerInRoom={snapshot.partnerInRoom}
          prints={snapshot.prints}
          activeSlotIndex={activeSlotIndex}
          onNodeAction={handleNodeAction}
          onReady={() => setSceneReady(true)}
          onError={handleSceneError}
        />
      </View>

      {!sceneReady && !sceneError ? (
        <View pointerEvents="none" style={styles.loadingOverlay}>
          <View style={styles.loadingPill}>
            <ActivityIndicator color="#F3D39C" />
            <Text style={styles.loadingText}>正在推开 2400K 暖灯书房…</Text>
          </View>
        </View>
      ) : null}

      {sceneError ? (
        <View style={styles.errorCard}>
          <Text style={styles.errorTitle}>3D 房间暂未加载完成</Text>
          <Text style={styles.errorDesc}>{sceneError}</Text>
          <PrimaryButton compact label="轻触重试" onPress={handleSceneRetry} />
          <PrimaryButton compact label="返回探索" onPress={() => router.back()} />
        </View>
      ) : null}

      {/* Top HUD: leave / back to center / atmosphere & presence / shortcuts */}
      <View
        pointerEvents="box-none"
        style={[styles.topBar, { top: Math.max(insets.top, 12) + 4 }]}
      >
        <View style={styles.hudGroup}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="离开房间"
            onPress={() => router.back()}
            style={[styles.glassPill, styles.glassPillRow]}
          >
            <ArrowLeft size={13} color="#FFF9EE" strokeWidth={2.2} />
            <Text style={styles.pillText}>离开房间</Text>
          </Pressable>
          {stationId !== 'center' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="退回全屋环视"
              onPress={() => setStationId('center')}
              style={[styles.glassPill, styles.glassPillRow]}
            >
              <Scan size={13} color="#F3D39C" strokeWidth={2.2} />
              <Text style={styles.pillAccent}>退回全屋环视</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.hudGroup}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="窗景与氛围"
            onPress={() => setAtmoSheetOpen(true)}
            style={[styles.glassPill, styles.glassPillRow]}
          >
            <View
              style={[
                styles.presenceDot,
                {
                  backgroundColor: snapshot.partnerInRoom
                    ? '#FFB067'
                    : 'rgba(243,211,156,0.55)',
                },
              ]}
            />
            <Text style={styles.pillText}>{copresenceLabel}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="胶片暗盒"
            onPress={handleOpenDarkroom}
            style={styles.hudIconBtn}
          >
            <Film size={15} color="#F3D39C" strokeWidth={2.1} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="去聊天"
            onPress={() => router.push('/conversation' as never)}
            style={styles.hudIconBtn}
          >
            <MessageCircle size={15} color="#F3D39C" strokeWidth={2.1} />
          </Pressable>
        </View>
      </View>

      <LocalDemoBanner
        subject="沉浸房间"
        style={[styles.demoBanner, { top: Math.max(insets.top, 12) + 46 }]}
      />

      {toast ? (
        <View style={[styles.toast, { bottom: Math.max(insets.bottom, 12) + 118 }]}>
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}

      {/* Bottom dock: station actions, gesture hint, station switcher */}
      <View
        pointerEvents="box-none"
        style={[styles.bottomDock, { bottom: Math.max(insets.bottom, 12) + 8 }]}
      >
        {stationId === 'desk' ? (
          <View style={styles.contextActionsRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerWarmLamp();
                showToast('轻触暖灯，一束 2400K 暖意已点亮');
              }}
              style={styles.actionPill}
            >
              <Text style={styles.actionPillText}>书桌暖灯共鸣</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={handleOpenDarkroom}
              style={styles.actionPill}
            >
              <Text style={styles.actionPillText}>显影冲印胶片</Text>
            </Pressable>
          </View>
        ) : null}

        {stationId === 'bookshelf' ? (
          <View style={styles.contextActionsRow}>
            <Pressable accessibilityRole="button" onPress={openMamai} style={styles.actionPill}>
              <Text style={styles.actionPillText}>找麦麦聊聊</Text>
            </Pressable>
          </View>
        ) : null}

        {stationId === 'photowall' ? (
          <View style={styles.contextActionsRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                showToast(`照片墙 ${snapshot.prints.length}/${ROOM_PHOTO_WALL_LIMIT} · 轻触拍立得翻看手记`)
              }
              style={styles.actionPill}
            >
              <Text style={styles.actionPillText}>
                翻看晾片手记 {snapshot.prints.length}/{ROOM_PHOTO_WALL_LIMIT}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={handleOpenDarkroom}
              style={styles.actionPill}
            >
              <Text style={styles.actionPillText}>冲印新相纸</Text>
            </Pressable>
          </View>
        ) : null}

        <Text style={styles.gestureHint}>{stationMeta.hint}</Text>

        <View style={styles.stationDock}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.stationScroll}
          >
            {ROOM_STATION_ORDER.map((id) => {
              const station = ROOM_STATIONS[id];
              const active = id === stationId;
              return (
                <Pressable
                  key={id}
                  accessibilityRole="button"
                  accessibilityLabel={station.label}
                  onPress={() => setStationId(id)}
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
  panoramaLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: '100%',
    height: '100%',
    justifyContent: 'center',
  },
  panoramaFill: { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' },
  panoramaShade: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(12, 9, 7, 0.45)',
  },
  panorama: { width: '100%', aspectRatio: 16 / 9 },
  loadingOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '62%',
    alignItems: 'center',
  },
  loadingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(20, 14, 9, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(243, 211, 156, 0.28)',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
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
  hudGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  hudIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(24, 17, 12, 0.84)',
    borderWidth: 1,
    borderColor: 'rgba(243, 211, 156, 0.24)',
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
  bottomDock: {
    position: 'absolute',
    left: 12,
    right: 12,
    alignItems: 'center',
    gap: 8,
  },
  contextActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  actionPill: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: 'rgba(24, 17, 12, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(243, 211, 156, 0.35)',
  },
  actionPillText: {
    color: '#F3D39C',
    fontSize: 12,
    fontWeight: '700',
  },
  gestureHint: {
    color: 'rgba(255, 249, 238, 0.82)',
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.65)',
    textShadowRadius: 6,
    paddingHorizontal: 16,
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
    alignSelf: 'stretch',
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
