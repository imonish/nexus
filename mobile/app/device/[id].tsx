import type { UseQueryResult } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { Cpu, MapPin, MemoryStick, SearchX } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { ConnectionPill } from '@/components/ConnectionPill';
import { DeviceControls } from '@/components/device/DeviceControls';
import { TaskManager } from '@/components/device/TaskManager';
import { BatteryReadout, LoadTile } from '@/components/device/Vitals';
import { QueryView } from '@/components/QueryView';
import { Screen } from '@/components/Screen';
import { AppText, EmptyState, GlassCard, GlassPill, SkeletonCard } from '@/components/ui';
import { spacing } from '@/constants/theme';
import type { Device, ProcessInfo } from '@/lib/api/types';
import { formatUptime, phoneLabel, timeAgo } from '@/lib/format';
import { useDevice, useProcesses } from '@/lib/hooks/queries';
import { useNow } from '@/lib/hooks/useNow';
import { useOwnDeviceId } from '@/lib/hooks/useOwnDeviceId';
import { useRefresh } from '@/lib/hooks/useRefresh';

/** "Laptop · up 3 d 4 h" or "Laptop · last seen 5 min ago". */
function describeDevice(device: Device, now: Date, ownId: string | null): string {
  const kind = device.kind === 'laptop' ? 'Laptop' : phoneLabel(device.id, ownId);
  if (!device.online) return `${kind} · last seen ${timeAgo(device.last_seen, now)}`;
  if (device.uptime_s !== null) return `${kind} · up ${formatUptime(device.uptime_s)}`;
  return kind;
}

/** Back to wherever the user came from; straight to Home after a deep link. */
function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/home');
}

/**
 * Device detail: live vitals, controls and the task manager.
 * The device comes from the same cached list as Home, so live updates from
 * the hub show up here too without asking again.
 */
export default function DeviceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const now = useNow();
  const ownId = useOwnDeviceId();
  const device = useDevice(id);
  const current = device.data ?? null;
  // Phones don't report running apps, and an offline laptop can't.
  const showsApps = current?.kind === 'laptop' && current.online;
  const processes = useProcesses(id, showsApps);

  const { refreshing, onRefresh } = useRefresh(() =>
    Promise.all([device.refetch(), showsApps ? processes.refetch() : null]),
  );

  return (
    <Screen
      title={current?.name ?? 'Device'}
      subtitle={current ? describeDevice(current, now, ownId) : undefined}
      headerRight={
        current ? (
          <GlassPill
            size="sm"
            label={current.online ? 'Online' : 'Offline'}
            tone={current.online ? 'success' : 'danger'}
          />
        ) : undefined
      }
      onBack={goBack}
      withTabBar={false}
      refreshing={refreshing}
      onRefresh={onRefresh}>
      <QueryView
        query={device}
        errorTitle="Couldn't load this device"
        loading={
          <View style={styles.content}>
            <SkeletonCard lines={2} />
            <SkeletonCard lines={2} />
            <SkeletonCard lines={4} />
          </View>
        }>
        {(found) =>
          found ? (
            <DeviceDetail device={found} now={now} processes={processes} />
          ) : (
            <EmptyState
              icon={SearchX}
              title="Device not found"
              message="Your hub doesn't know this device any more. It may have been removed."
              actionLabel="Back to Home"
              onAction={goBack}
            />
          )
        }
      </QueryView>
    </Screen>
  );
}

type DeviceDetailProps = {
  device: Device;
  now: Date;
  processes: UseQueryResult<ProcessInfo[], Error>;
};

function DeviceDetail({ device, now, processes }: DeviceDetailProps) {
  const isLaptop = device.kind === 'laptop';

  return (
    <View>
      <View style={[styles.content, device.online ? null : styles.dimmed]}>
        <GlassCard>
          <BatteryReadout battery={device.battery} />
        </GlassCard>
        {isLaptop ? (
          <View style={styles.tiles}>
            <LoadTile icon={Cpu} label="CPU" value={device.cpu_percent} />
            <LoadTile icon={MemoryStick} label="Memory" value={device.ram_percent} />
          </View>
        ) : null}
      </View>
      <View style={styles.updated}>
        <AppText variant="caption" tone="tertiary">
          {device.online
            ? `Updated ${timeAgo(device.last_seen, now)}`
            : `Last seen ${timeAgo(device.last_seen, now)}`}
        </AppText>
        <ConnectionPill />
      </View>

      {isLaptop ? (
        <>
          <DeviceControls device={device} />
          <TaskManager device={device} processes={processes} now={now} />
        </>
      ) : (
        <>
          <GlassCard padding={0} style={styles.phoneNote}>
            <EmptyState
              icon={MapPin}
              title="Lost it?"
              message={`See ${device.name} on a map and make it ring, even on silent.`}
              actionLabel="Find my phone"
              onAction={() => router.push({ pathname: '/find-phone', params: { id: device.id } })}
            />
          </GlassCard>
          <AppText variant="footnote" tone="secondary" align="center">
            {"Android and iOS keep each app's data private, so the task manager is for laptops."}
          </AppText>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: spacing.md,
  },
  tiles: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  dimmed: {
    opacity: 0.45,
  },
  updated: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    paddingHorizontal: spacing.xs,
  },
  phoneNote: {
    marginTop: spacing.xxl,
  },
});
