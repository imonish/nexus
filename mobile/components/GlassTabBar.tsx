import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { AppText, GlassSurface } from '@/components/ui';
import { TAB_BAR_HEIGHT, TAB_BAR_MAX_WIDTH, tabBarBottomOffset } from '@/constants/layout';
import { colors, motion, radii, spacing } from '@/constants/theme';
import { selectionHaptic } from '@/lib/haptics';

const INNER_PADDING = 4;

/**
 * Floating glass tab bar. The selected tab sits on a bright white pill with a
 * blue icon and label; the pill slides between tabs. Taps follow the same
 * rules as the built-in tab bar (tabPress event first, then navigate).
 */
export function GlassTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets,
}: BottomTabBarProps) {
  const [barWidth, setBarWidth] = useState(0);
  const tabWidth = barWidth > 0 ? (barWidth - INNER_PADDING * 2) / state.routes.length : 0;

  const offset = useSharedValue(0);
  useEffect(() => {
    offset.set(withTiming(state.index * tabWidth, { duration: motion.base }));
  }, [offset, state.index, tabWidth]);
  const indicatorStyle = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }));

  return (
    <View style={[styles.wrapper, { bottom: tabBarBottomOffset(insets.bottom) }]}>
      <GlassSurface
        radius={radii.pill}
        strong
        highlight
        style={styles.bar}
        onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
        accessibilityRole="tablist">
        {tabWidth > 0 ? (
          <Animated.View style={[styles.indicator, { width: tabWidth }, indicatorStyle]} />
        ) : null}
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const focused = state.index === index;
          const label =
            typeof options.tabBarLabel === 'string'
              ? options.tabBarLabel
              : (options.title ?? route.name);
          const color = focused ? colors.accent : colors.text;

          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!focused && !event.defaultPrevented) {
              selectionHaptic();
              navigateToTab(route.key);
            }
          };

          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
              testID={options.tabBarButtonTestID}
              onPress={onPress}
              onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
              style={styles.tab}>
              {options.tabBarIcon?.({ focused, color, size: 22 })}
              <AppText
                variant="caption"
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={[styles.label, { color }]}>
                {label}
              </AppText>
            </Pressable>
          );
        })}
      </GlassSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    alignItems: 'center',
    pointerEvents: 'box-none',
  },
  bar: {
    width: '100%',
    maxWidth: TAB_BAR_MAX_WIDTH,
    height: TAB_BAR_HEIGHT,
    flexDirection: 'row',
    padding: INNER_PADDING,
    boxShadow: `0 10px 30px ${colors.shadow}`,
  },
  indicator: {
    position: 'absolute',
    top: INNER_PADDING,
    bottom: INNER_PADDING,
    left: INNER_PADDING,
    borderRadius: radii.pill,
    backgroundColor: colors.glass.selected,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  label: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '600',
  },
});
