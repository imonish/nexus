import { useRef } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { clockText } from '@/lib/lion/summary';

import { useInk } from './InkContext';

/** The sun can be moved from dawn until night, like in the lion's sky. */
export const FIRST_HOUR = 5.4;
export const LAST_HOUR = 20;
const WIDTH = 118;
const DOT = 18;

const clamp = (value: number) => Math.min(LAST_HOUR, Math.max(FIRST_HOUR, value));

/** The little slider beside the clock in Daylight. Dragging across the sky does the same. */
export function SunTrack({ hour, onHour }: { hour: number; onHour: (hour: number) => void }) {
  const ink = useInk();
  const left = useRef(0);
  const part = (clamp(hour) - FIRST_HOUR) / (LAST_HOUR - FIRST_HOUR);

  const move = (event: GestureResponderEvent) => {
    const x = (event.nativeEvent.pageX - left.current) / WIDTH;
    onHour(clamp(FIRST_HOUR + Math.min(1, Math.max(0, x)) * (LAST_HOUR - FIRST_HOUR)));
  };

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Time of day"
      accessibilityValue={{ text: clockText(hour) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) =>
        onHour(clamp(hour + (event.nativeEvent.actionName === 'increment' ? 1 : -1)))
      }
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event) => {
        left.current = event.nativeEvent.pageX - event.nativeEvent.locationX;
        move(event);
      }}
      onResponderMove={move}
      style={styles.track}>
      <View style={[styles.line, { backgroundColor: ink.text }]} />
      <View style={[styles.dot, { backgroundColor: ink.text, left: part * WIDTH - DOT / 2 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: WIDTH,
    height: 44,
    justifyContent: 'center',
  },
  line: {
    height: 2,
    borderRadius: 2,
    opacity: 0.3,
    pointerEvents: 'none',
  },
  dot: {
    position: 'absolute',
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    pointerEvents: 'none',
  },
});
