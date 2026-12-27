import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { AppText, PressableScale } from '@/components/ui';
import { HOME_PADDING } from '@/constants/layout';

import { useInk } from './InkContext';

type HomeHeaderProps = {
  top: number;
  live: boolean;
  /** Set while the numbers are sample data. Tapping asks to connect the real laptop. */
  onLeaveDemo: (() => void) | null;
  /** Asks the hub for everything again. */
  onRefresh: () => void;
};

/** "Nexus" on the left; on the right, whether the numbers are live, or not real at all. */
export function HomeHeader({ top, live, onLeaveDemo, onRefresh }: HomeHeaderProps) {
  const ink = useInk();
  const reduceMotion = useReducedMotion();
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (!live && !reduceMotion) {
      pulse.set(withRepeat(withTiming(0.25, { duration: 700 }), -1, true));
    } else {
      cancelAnimation(pulse);
      pulse.set(withTiming(1, { duration: 200 }));
    }
  }, [live, reduceMotion, pulse]);
  const dot = useAnimatedStyle(() => ({ opacity: pulse.get() }));

  return (
    <View style={[styles.header, { top }]}>
      <AppText variant="headline" weight="600" style={{ color: ink.text }}>
        Nexus
      </AppText>
      {onLeaveDemo ? (
        <PressableScale
          onPress={onLeaveDemo}
          accessibilityLabel="Sample data. Connect your laptop"
          style={[styles.demo, { backgroundColor: ink.fill }]}>
          <View style={[styles.dot, { backgroundColor: ink.warn }]} />
          <AppText variant="subhead" style={{ color: ink.text }}>
            Sample data · Connect
          </AppText>
        </PressableScale>
      ) : (
        <PressableScale
          onPress={onRefresh}
          accessibilityLabel={live ? 'Live updates on' : 'Reconnecting'}
          accessibilityHint="Refreshes your devices"
          accessibilityLiveRegion="polite"
          style={styles.live}>
          <Animated.View
            style={[styles.dot, { backgroundColor: live ? ink.live : ink.warn }, dot]}
          />
          <AppText variant="subhead" style={{ color: ink.text }}>
            {live ? 'Live' : 'Reconnecting…'}
          </AppText>
        </PressableScale>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    position: 'absolute',
    left: HOME_PADDING,
    right: HOME_PADDING,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    pointerEvents: 'box-none',
  },
  demo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 99,
  },
  live: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 44,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
