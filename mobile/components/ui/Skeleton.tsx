import { useEffect } from 'react';
import {
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { colors, spacing, withAlpha } from '@/constants/theme';

import { GlassCard } from './GlassCard';

export type SkeletonProps = {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
};

/** Grey placeholder block that gently pulses while content loads (static with reduce motion). */
export function Skeleton({ width = '100%', height = 14, radius = 8, style }: SkeletonProps) {
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(0.5);

  useEffect(() => {
    if (reduceMotion) return;
    opacity.set(withRepeat(withTiming(1, { duration: 900 }), -1, true));
    return () => cancelAnimation(opacity);
  }, [opacity, reduceMotion]);

  const pulseStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  return (
    <Animated.View
      style={[styles.block, { width, height, borderRadius: radius }, pulseStyle, style]}
    />
  );
}

/** A glass card filled with skeleton lines: the loading state for list screens. */
export function SkeletonCard({
  lines = 3,
  style,
}: {
  lines?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View accessible accessibilityLabel="Loading" accessibilityState={{ busy: true }} style={style}>
      <GlassCard>
        <View style={styles.cardContent}>
          <Skeleton width="45%" height={18} />
          {Array.from({ length: lines }, (_, index) => (
            <Skeleton key={index} width={index === lines - 1 ? '70%' : '100%'} />
          ))}
        </View>
      </GlassCard>
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    backgroundColor: withAlpha(colors.text, 0.08),
  },
  cardContent: {
    gap: spacing.md,
  },
});
