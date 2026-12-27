import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import type { Device } from '@/lib/api/types';

import { useInk } from './InkContext';

/** At or below this the number turns red, unless it is charging. */
const LOW = 20;

type BatteryNumberProps = {
  battery: Device['battery'];
  size: number;
  /** Set in a narrow column: "100%" is then drawn smaller, so all of it fits. */
  narrow?: boolean;
};

/** The big thin battery number, "82%". */
export function BatteryNumber({ battery, size: height, narrow }: BatteryNumberProps) {
  const ink = useInk();
  const percent = battery ? Math.round(battery.percent) : null;
  const size = narrow && percent === 100 ? height * 0.76 : height;
  const low = percent !== null && percent <= LOW && !battery?.charging;
  const color = low ? ink.danger : ink.text;
  return (
    <View style={styles.row}>
      <AppText
        weight="300"
        maxFontSizeMultiplier={1.15}
        numberOfLines={1}
        style={{
          color,
          fontSize: size,
          // The full height, so the names under every number stay on one line.
          lineHeight: Math.round(height * 1.12),
          flexShrink: 0,
          letterSpacing: size * -0.05,
          fontVariant: ['tabular-nums'],
        }}>
        {percent ?? '—'}
      </AppText>
      {percent !== null ? (
        <AppText
          weight="300"
          maxFontSizeMultiplier={1.15}
          style={[styles.sign, { color, fontSize: size * 0.42, lineHeight: height * 0.72 }]}>
          %
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  sign: {
    marginLeft: 3,
    opacity: 0.75,
  },
});
