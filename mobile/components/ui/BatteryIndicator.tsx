import { Zap } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { colors, spacing, withAlpha } from '@/constants/theme';

import { AppText } from './AppText';

export type BatteryIndicatorProps = {
  /** 0–100, or null when the device has no battery / reports none. */
  percent: number | null;
  charging: boolean;
  size?: 'sm' | 'md';
  showLabel?: boolean;
};

const DIMENSIONS = {
  sm: { width: 24, height: 12, radius: 3.5 },
  md: { width: 34, height: 16, radius: 5 },
} as const;

export function batteryColor(percent: number | null, charging: boolean): string {
  if (charging) return colors.success;
  if (percent !== null && percent <= 20) return colors.danger;
  return colors.text;
}

/** iOS-style battery: outline + fill level, green when charging, red when low. */
export function BatteryIndicator({
  percent,
  charging,
  size = 'sm',
  showLabel = false,
}: BatteryIndicatorProps) {
  const { width, height, radius } = DIMENSIONS[size];
  const level = percent === null ? 0 : Math.min(100, Math.max(0, percent));
  const fill = batteryColor(percent, charging);
  const inner = width - 4;
  const spoken =
    percent === null
      ? 'Battery unknown'
      : `Battery ${Math.round(level)} percent${charging ? ', charging' : ''}`;

  return (
    <View style={styles.row} accessible accessibilityLabel={spoken}>
      {showLabel ? (
        <AppText variant="footnote" tone="secondary">
          {percent === null ? '—' : `${Math.round(level)}%`}
        </AppText>
      ) : null}
      <View style={styles.row}>
        <View style={[styles.body, { width, height, borderRadius: radius }]}>
          <View
            style={{
              width: Math.max(level > 0 ? 2 : 0, (inner * level) / 100),
              height: height - 4,
              borderRadius: radius - 1.5,
              backgroundColor: fill,
            }}
          />
          {charging ? (
            <View style={styles.bolt}>
              <Zap size={height - 3} color={colors.white} fill={colors.white} strokeWidth={1.5} />
            </View>
          ) : null}
        </View>
        <View style={[styles.cap, { height: height * 0.4 }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  body: {
    borderWidth: 1.2,
    borderColor: withAlpha(colors.text, 0.35),
    padding: 1.4,
    justifyContent: 'center',
  },
  bolt: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cap: {
    width: 2,
    marginLeft: -3,
    borderTopRightRadius: 1,
    borderBottomRightRadius: 1,
    backgroundColor: withAlpha(colors.text, 0.35),
  },
});
