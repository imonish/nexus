import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { TalkButton } from '@/components/TalkButton';
import { AppText, GlassSurface } from '@/components/ui';
import { dayInk } from '@/constants/ink';
import { TAB_BAR_HEIGHT, TAB_BAR_MAX_WIDTH, tabBarBottomOffset } from '@/constants/layout';
import { colors, motion, radii, spacing } from '@/constants/theme';
import { useTalk } from '@/lib/assistant/talk';
import { selectionHaptic } from '@/lib/haptics';
import { useLion } from '@/lib/lion/store';

const INNER_PADDING = 5;
const MIC_GAP = 10;

/**
 * Floating tab bar with the mic beside it. The selected tab sits on a pill that
 * slides between tabs. Taps follow the same rules as the built-in tab bar
 * (tabPress event first, then navigate).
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

  const current = state.routes[state.index].name;
  // Over Daylight's bright sky the bar turns light, with dark text.
  const day = useLion((lion) => lion.day) && current === 'home';
  const listening = useTalk((talk) => talk.phase === 'listening');
  const barStyle = useAnimatedStyle(() => ({
    opacity: withTiming(listening ? 0 : 1, { duration: motion.base }),
  }));
  const open = (name: string) => {
    const route = state.routes.find((entry) => entry.name === name);
    if (route) navigateToTab(route.key);
  };

  return (
    <View style={[styles.wrapper, { bottom: tabBarBottomOffset(insets.bottom) }]}>
      <View style={styles.row}>
        <Animated.View
          pointerEvents={listening ? 'none' : 'auto'}
          style={[styles.barWrap, barStyle]}>
          <GlassSurface
            radius={radii.pill}
            strong
            highlight={!day}
            fillColor={day ? dayInk.sheet : undefined}
            style={styles.bar}
            onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
            accessibilityRole="tablist">
            {tabWidth > 0 ? (
              <Animated.View
                style={[
                  styles.indicator,
                  { width: tabWidth },
                  day ? { backgroundColor: 'rgba(26, 21, 14, 0.09)' } : null,
                  indicatorStyle,
                ]}
              />
            ) : null}
            {state.routes.map((route, index) => {
              const { options } = descriptors[route.key];
              const focused = state.index === index;
              const label =
                typeof options.tabBarLabel === 'string'
                  ? options.tabBarLabel
                  : (options.title ?? route.name);
              const color = day
                ? focused
                  ? dayInk.text
                  : dayInk.dim
                : focused
                  ? colors.text
                  : colors.textSecondary;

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
                  {options.tabBarIcon?.({ focused, color, size: 20 })}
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
        </Animated.View>
        {current === 'assistant' ? null : (
          <TalkButton onTap={() => open('assistant')} onHold={() => open('home')} />
        )}
      </View>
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
  row: {
    width: '100%',
    maxWidth: TAB_BAR_MAX_WIDTH,
    flexDirection: 'row',
    gap: MIC_GAP,
    pointerEvents: 'box-none',
  },
  barWrap: {
    flex: 1,
  },
  bar: {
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
    fontSize: 11,
    lineHeight: 13,
    fontWeight: '500',
    letterSpacing: -0.1,
  },
});
