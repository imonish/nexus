import { ChevronRight, Laptop, Smartphone } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { BatteryReadout, LoadMeter } from '@/components/device/Vitals';
import { AppText, GlassCard, StatusDot } from '@/components/ui';
import { colors, spacing } from '@/constants/theme';
import type { Device } from '@/lib/api/types';
import { formatUptime, phoneLabel, timeAgo } from '@/lib/format';
import { useOwnDeviceId } from '@/lib/hooks/useOwnDeviceId';

type DeviceCardProps = {
  device: Device;
  now: Date;
  /** Opens the device's detail screen. */
  onPress?: () => void;
};

function spokenSummary(device: Device): string {
  const parts = [device.name, device.kind, device.online ? 'online' : 'offline'];
  if (device.battery) {
    parts.push(
      `battery ${Math.round(device.battery.percent)} percent${device.battery.charging ? ', charging' : ''}`,
    );
  }
  if (device.cpu_percent !== null) parts.push(`CPU ${Math.round(device.cpu_percent)} percent`);
  if (device.ram_percent !== null) parts.push(`memory ${Math.round(device.ram_percent)} percent`);
  return parts.join(', ');
}

/** Home screen card: big thin battery number, live CPU/RAM bars, online state. */
export function DeviceCard({ device, now, onPress }: DeviceCardProps) {
  const Icon = device.kind === 'phone' ? Smartphone : Laptop;
  const ownId = useOwnDeviceId();

  return (
    <GlassCard
      onPress={onPress}
      accessibilityLabel={spokenSummary(device)}
      accessibilityHint={
        onPress
          ? device.kind === 'laptop'
            ? 'Opens controls and running apps'
            : 'Opens battery details'
          : undefined
      }>
      <View style={styles.header}>
        <View style={styles.iconWrap}>
          <Icon size={20} color={colors.text} strokeWidth={1.8} />
        </View>
        <View style={styles.titleBlock}>
          <AppText variant="headline">{device.name}</AppText>
          <AppText variant="footnote" tone="secondary">
            {device.online
              ? device.uptime_s !== null
                ? `Up ${formatUptime(device.uptime_s)}`
                : device.kind === 'phone'
                  ? phoneLabel(device.id, ownId)
                  : 'Online'
              : `Last seen ${timeAgo(device.last_seen, now)}`}
          </AppText>
        </View>
        <View style={styles.status}>
          <StatusDot tone={device.online ? 'success' : 'danger'} />
          <AppText variant="footnote" tone={device.online ? 'success' : 'danger'} weight="600">
            {device.online ? 'Online' : 'Offline'}
          </AppText>
          {onPress ? <ChevronRight size={18} color={colors.textTertiary} strokeWidth={2} /> : null}
        </View>
      </View>

      <BatteryReadout
        battery={device.battery}
        style={[styles.battery, device.online ? null : styles.dimmed]}
      />

      {device.cpu_percent !== null || device.ram_percent !== null ? (
        <View style={[styles.meters, device.online ? null : styles.dimmed]}>
          {device.cpu_percent !== null ? (
            <LoadMeter label="CPU" value={device.cpu_percent} />
          ) : null}
          {device.ram_percent !== null ? (
            <LoadMeter label="RAM" value={device.ram_percent} />
          ) : null}
        </View>
      ) : null}

      {device.online ? (
        <AppText variant="caption" tone="tertiary" style={styles.footer}>
          Updated {timeAgo(device.last_seen, now)}
        </AppText>
      ) : null}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.wash,
  },
  titleBlock: {
    flex: 1,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  battery: {
    marginTop: spacing.lg,
  },
  meters: {
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  footer: {
    marginTop: spacing.md,
  },
  dimmed: {
    opacity: 0.45,
  },
});
