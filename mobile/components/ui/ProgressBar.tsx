import { useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { colors, motion, radii, toneColors, type Tone } from '@/constants/theme';

export type ProgressBarProps = {
  /** 0–100. */
  value: number;
  tone?: Tone;
  height?: number;
  /** What the bar measures, for screen readers, e.g. "CPU". */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

/** Thin rounded bar. The fill animates smoothly when the value changes. */
export function ProgressBar({
  value,
  tone = 'accent',
  height = 6,
  accessibilityLabel,
  style,
}: ProgressBarProps) {
  const clamped = Math.min(100, Math.max(0, value));
  const progress = useSharedValue(clamped);

  useEffect(() => {
    progress.set(withTiming(clamped, { duration: motion.slow }));
  }, [progress, clamped]);

  const fillStyle = useAnimatedStyle(() => ({ width: `${progress.get()}%` }));

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped) }}
      style={[styles.track, { height, borderRadius: height / 2 }, style]}>
      <Animated.View
        style={[
          styles.fill,
          { borderRadius: height / 2, backgroundColor: toneColors[tone] },
          fillStyle,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    overflow: 'hidden',
    backgroundColor: colors.glass.track,
  },
  fill: {
    height: '100%',
    borderRadius: radii.pill,
  },
});
