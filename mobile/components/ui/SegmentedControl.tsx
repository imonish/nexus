import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { colors, motion, radii, spacing, touchTarget } from '@/constants/theme';
import { selectionHaptic } from '@/lib/haptics';

import { AppText } from './AppText';
import { GlassSurface } from './GlassSurface';

export type Segment<T extends string> = { value: T; label: string };

export type SegmentedControlProps<T extends string> = {
  segments: readonly Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

const PADDING = 4;

/** Glass track with a bright white pill (blue text) that slides to the selected segment. */
export function SegmentedControl<T extends string>({
  segments,
  value,
  onChange,
  accessibilityLabel,
  style,
}: SegmentedControlProps<T>) {
  const [trackWidth, setTrackWidth] = useState(0);
  const selectedIndex = Math.max(
    0,
    segments.findIndex((segment) => segment.value === value),
  );
  const segmentWidth = trackWidth > 0 ? (trackWidth - PADDING * 2) / segments.length : 0;

  const offset = useSharedValue(0);
  useEffect(() => {
    offset.set(withTiming(selectedIndex * segmentWidth, { duration: motion.base }));
  }, [offset, selectedIndex, segmentWidth]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.get() }],
  }));

  return (
    <GlassSurface
      radius={radii.pill}
      style={[styles.track, style]}
      onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}>
      {segmentWidth > 0 ? (
        <Animated.View style={[styles.indicator, { width: segmentWidth }, indicatorStyle]} />
      ) : null}
      <View style={styles.row}>
        {segments.map((segment) => {
          const selected = segment.value === value;
          return (
            <Pressable
              key={segment.value}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={segment.label}
              onPress={() => {
                if (selected) return;
                selectionHaptic();
                onChange(segment.value);
              }}
              style={styles.segment}>
              <AppText
                variant="subhead"
                weight="600"
                style={{ color: selected ? colors.accent : colors.text }}
                numberOfLines={1}>
                {segment.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  track: {
    height: touchTarget,
    padding: PADDING,
  },
  indicator: {
    position: 'absolute',
    top: PADDING,
    left: PADDING,
    bottom: PADDING,
    borderRadius: radii.pill,
    backgroundColor: colors.glass.selected,
    boxShadow: `0 2px 10px ${colors.shadow}`,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
});
