import { StyleSheet, View } from 'react-native';

import { toneColors, withAlpha, type Tone } from '@/constants/theme';

export type StatusDotProps = {
  tone: Tone;
  size?: number;
  /** Spoken by screen readers, e.g. "Online". Leave out if a text label sits next to the dot. */
  accessibilityLabel?: string;
};

/** Small coloured dot with a soft halo: green online, red offline, orange busy, blue done. */
export function StatusDot({ tone, size = 8, accessibilityLabel }: StatusDotProps) {
  const color = toneColors[tone];
  const halo = size * 2;
  return (
    <View
      accessible={!!accessibilityLabel}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.halo,
        {
          width: halo,
          height: halo,
          borderRadius: halo / 2,
          backgroundColor: withAlpha(color, 0.22),
        },
      ]}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}

const styles = StyleSheet.create({
  halo: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
