import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText, BatteryIndicator, GlassCard, ProgressBar, batteryColor } from '@/components/ui';
import { colors, spacing, type Tone } from '@/constants/theme';
import type { Device } from '@/lib/api/types';

/** CPU/RAM colour: blue normally, orange when busy, red when nearly full. */
export function loadTone(percent: number): Tone {
  if (percent >= 85) return 'danger';
  if (percent >= 60) return 'warning';
  return 'accent';
}

/** Big thin battery number, with the battery icon and "Charging" / "On battery" beside it. */
export function BatteryReadout({
  battery,
  style,
}: {
  battery: Device['battery'];
  style?: StyleProp<ViewStyle>;
}) {
  const percent = battery ? Math.round(battery.percent) : null;
  const spoken = battery
    ? `Battery ${percent} percent, ${battery.charging ? 'charging' : 'on battery'}`
    : 'No battery';

  return (
    <View style={[styles.batteryRow, style]} accessible accessibilityLabel={spoken}>
      <View style={styles.bigNumber}>
        <AppText
          variant="display"
          style={{ color: percent !== null && percent <= 20 ? colors.danger : colors.text }}>
          {percent ?? '—'}
        </AppText>
        {percent !== null ? (
          <AppText variant="title" weight="300" tone="secondary" style={styles.percentSign}>
            %
          </AppText>
        ) : null}
      </View>
      <View style={styles.batteryMeta}>
        <BatteryIndicator percent={percent} charging={battery?.charging ?? false} size="md" />
        <AppText
          variant="footnote"
          weight="600"
          style={{
            color: battery ? batteryColor(percent, battery.charging) : colors.textSecondary,
          }}>
          {battery ? (battery.charging ? 'Charging' : 'On battery') : 'No battery'}
        </AppText>
      </View>
    </View>
  );
}

/** One-line meter for cards: "CPU ▓▓▓░░░ 23%". */
export function LoadMeter({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.meter}>
      <AppText variant="caption" tone="secondary" style={styles.meterLabel}>
        {label}
      </AppText>
      <ProgressBar
        value={value}
        tone={loadTone(value)}
        accessibilityLabel={label}
        style={styles.meterBar}
      />
      <AppText variant="caption" style={styles.meterValue}>
        {Math.round(value)}%
      </AppText>
    </View>
  );
}

/** Half-width tile with a big thin percentage, for the device detail screen. */
export function LoadTile({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: number | null;
}) {
  const rounded = value === null ? null : Math.round(value);
  return (
    <GlassCard
      padding={spacing.lg}
      style={styles.tile}
      accessibilityLabel={
        rounded === null ? `${label} not reported` : `${label} ${rounded} percent`
      }>
      <View style={styles.tileLabel}>
        <Icon size={14} color={colors.textSecondary} strokeWidth={2} />
        <AppText variant="caption" tone="secondary">
          {label}
        </AppText>
      </View>
      <View style={styles.bigNumber}>
        <AppText variant="stat">{rounded ?? '—'}</AppText>
        {rounded !== null ? (
          <AppText variant="callout" weight="300" tone="secondary" style={styles.tilePercent}>
            %
          </AppText>
        ) : null}
      </View>
      <ProgressBar value={rounded ?? 0} tone={loadTone(rounded ?? 0)} style={styles.tileBar} />
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  batteryRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  bigNumber: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  percentSign: {
    marginBottom: 10,
    marginLeft: 2,
  },
  batteryMeta: {
    alignItems: 'flex-end',
    gap: spacing.xs,
    marginBottom: 12,
  },
  meter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  meterLabel: {
    width: 32,
  },
  meterBar: {
    flex: 1,
    width: undefined,
  },
  meterValue: {
    width: 40,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  tile: {
    flex: 1,
  },
  tileLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  tilePercent: {
    marginBottom: 5,
    marginLeft: 1,
  },
  tileBar: {
    marginTop: spacing.sm,
  },
});
