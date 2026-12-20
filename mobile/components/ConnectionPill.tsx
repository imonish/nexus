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

import { AppText, GlassSurface, StatusDot } from '@/components/ui';
import { radii, spacing, type Tone } from '@/constants/theme';
import type { RealtimeStatus } from '@/lib/api/ws';
import { useConnection } from '@/lib/store/realtime';

const LOOK: Record<RealtimeStatus, { label: string; tone: Tone }> = {
  connected: { label: 'Live', tone: 'success' },
  reconnecting: { label: 'Reconnecting…', tone: 'warning' },
  connecting: { label: 'Connecting…', tone: 'neutral' },
};

/** Small status pill: is Home showing live numbers right now? */
export function ConnectionPill() {
  const status = useConnection((state) => state.status);
  const reduceMotion = useReducedMotion();
  const pulse = useSharedValue(1);
  const { label, tone } = LOOK[status];
  const waiting = status !== 'connected';

  useEffect(() => {
    if (waiting && !reduceMotion) {
      pulse.set(withRepeat(withTiming(0.3, { duration: 700 }), -1, true));
    } else {
      cancelAnimation(pulse);
      pulse.set(withTiming(1, { duration: 200 }));
    }
  }, [waiting, reduceMotion, pulse]);

  const dotStyle = useAnimatedStyle(() => ({ opacity: pulse.get() }));

  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={status === 'connected' ? 'Live updates on' : label}
      accessibilityLiveRegion="polite">
      <GlassSurface radius={radii.pill} blur={false} style={styles.pill}>
        <Animated.View style={dotStyle}>
          <StatusDot tone={tone} size={7} />
        </Animated.View>
        <AppText
          variant="footnote"
          weight="600"
          tone={tone === 'warning' ? 'warning' : 'secondary'}>
          {label}
        </AppText>
      </GlassSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    height: 28,
  },
});
