import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Pause, Play } from 'lucide-react-native';
import { useThemeTokens } from '../theme';

export interface CapsuleAudioPlayerProps {
  uri: string;
  durationSec?: number | null;
  label?: string;
}

/**
 * Software-only playback bar for sealed/unsealed voice capsules.
 * Must NEVER be rendered while a capsule is undelivered or unopened (`spec.md` §6.6).
 */
export function CapsuleAudioPlayer({
  uri,
  durationSec,
  label = '点击收听封存的原声',
}: CapsuleAudioPlayerProps) {
  const tokens = useThemeTokens();
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);

  useEffect(() => {
    setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
    }).catch(() => {});
  }, []);

  const handleToggle = () => {
    try {
      if (status.playing) {
        player.pause();
        return;
      }
      if (status.didJustFinish) {
        void player.seekTo(0);
      }
      player.play();
    } catch {
      // Ignore transient playback failures in offline/mock environments.
    }
  };

  const displaySec = Math.round(
    status.duration > 0 ? status.duration : (durationSec ?? 0),
  );

  return (
    <Pressable
      onPress={handleToggle}
      style={[
        styles.bar,
        {
          borderColor: tokens.l1Border,
          backgroundColor: tokens.surfaceL1Bg,
        },
      ]}
    >
      <View style={[styles.playDot, { backgroundColor: tokens.tabBarActiveBg }]}>
        {status.playing ? (
          <Pause size={14} color={tokens.textAccent} strokeWidth={2.2} />
        ) : (
          <Play size={14} color={tokens.textAccent} strokeWidth={2.2} />
        )}
      </View>
      <View style={styles.meta}>
        <Text style={[styles.label, { color: tokens.textPrimary }]}>{label}</Text>
        <Text style={[styles.duration, { color: tokens.textSecondary }]}>
          {status.playing
            ? `${Math.round(status.currentTime)}s / ${displaySec || '--'}s`
            : displaySec > 0
              ? `${displaySec}″`
              : '原声'}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  playDot: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meta: {
    flex: 1,
    gap: 2,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
  },
  duration: {
    fontSize: 11,
  },
});
