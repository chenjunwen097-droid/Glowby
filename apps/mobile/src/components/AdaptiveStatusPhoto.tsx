import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';

const aspectRatioCache = new Map<string, number>();

const DEFAULT_ASPECT_RATIO = 4 / 3;
const MIN_ASPECT_RATIO = 0.75;
const MAX_ASPECT_RATIO = 1.65;

export function clampPhotoAspectRatio(
  width: number,
  height: number,
  minRatio = MIN_ASPECT_RATIO,
  maxRatio = MAX_ASPECT_RATIO,
): number {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return DEFAULT_ASPECT_RATIO;
  }
  const raw = width / height;
  if (raw < minRatio) return minRatio;
  if (raw > maxRatio) return maxRatio;
  return raw;
}

interface AdaptiveStatusPhotoProps {
  uri: string;
  accessibilityLabel: string;
  maxHeight: number;
  borderRadius?: number;
}

/**
 * Polaroid-style adaptive photo frame that fits portrait, square, and landscape photos
 * using clamped natural aspectRatio + `cover` without dark letterbox bars.
 * Ported from the old version (767a360) for AUDIT-15 (#75).
 */
export function AdaptiveStatusPhoto({
  uri,
  accessibilityLabel,
  maxHeight,
  borderRadius = 18,
}: AdaptiveStatusPhotoProps) {
  const [ratioState, setRatioState] = useState<{ uri: string; ratio: number }>(() => ({
    uri,
    ratio: aspectRatioCache.get(uri) ?? DEFAULT_ASPECT_RATIO,
  }));

  const effectiveRatio =
    ratioState.uri === uri ? ratioState.ratio : aspectRatioCache.get(uri) ?? DEFAULT_ASPECT_RATIO;

  return (
    <View
      testID="adaptive-status-photo-frame"
      style={[
        styles.frame,
        {
          aspectRatio: effectiveRatio,
          maxHeight,
          borderRadius,
        },
      ]}
    >
      <Image
        accessibilityLabel={accessibilityLabel}
        source={{ uri }}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        onLoad={(event) => {
          const source = event?.nativeEvent?.source;
          if (!source) return;
          const next = clampPhotoAspectRatio(source.width, source.height);
          aspectRatioCache.set(uri, next);
          setRatioState({ uri, ratio: next });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    overflow: 'hidden',
    alignSelf: 'center',
    backgroundColor: 'rgba(130, 108, 86, 0.1)',
  },
});
