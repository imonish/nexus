import { router } from 'expo-router';
import { Laptop } from 'lucide-react-native';
import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';

import { AskButton, ASK_BUTTON_SIZE } from '@/components/home/AskButton';
import { ConnectionPill } from '@/components/ConnectionPill';
import { DeviceCard } from '@/components/home/DeviceCard';
import { QuickScenes } from '@/components/home/QuickScenes';
import { QueryView } from '@/components/QueryView';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/components/SectionHeader';
import { EmptyState, GlassPill, SkeletonCard } from '@/components/ui';
import { spacing } from '@/constants/theme';
import type { Device } from '@/lib/api/types';
import { formatDayLabel, greetingFor } from '@/lib/format';
import { useDevices, useScenes } from '@/lib/hooks/queries';
import { useNow } from '@/lib/hooks/useNow';
import { useRefresh } from '@/lib/hooks/useRefresh';
import { selectApiMode, useSession } from '@/lib/store/session';

/** Laptops first (online before offline), then the phone. */
function sortDevices(devices: Device[]): Device[] {
  return [...devices].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'phone' ? 1 : -1;
    if (a.online !== b.online) return a.online ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export default function HomeScreen() {
  const now = useNow();
  const devices = useDevices();
  const scenes = useScenes();
  const refetchDevices = devices.refetch;
  const refetchScenes = scenes.refetch;
  const refetch = useCallback(
    () => Promise.all([refetchDevices(), refetchScenes()]),
    [refetchDevices, refetchScenes],
  );
  const { refreshing, onRefresh } = useRefresh(refetch);
  const isDemo = useSession(selectApiMode) === 'mock';

  return (
    <View style={styles.root}>
      <Screen
        eyebrow={formatDayLabel(now)}
        title={greetingFor(now)}
        headerRight={isDemo ? <GlassPill label="Demo" tone="accent" size="sm" /> : undefined}
        refreshing={refreshing}
        onRefresh={onRefresh}
        extraBottomSpace={ASK_BUTTON_SIZE}>
        <QuickScenes devices={devices.data} scenes={scenes.data} loading={scenes.isPending} />
        <SectionHeader
          title="Devices"
          first={!scenes.isPending && !scenes.data?.length}
          right={<ConnectionPill />}
        />
        <QueryView
          query={devices}
          errorTitle="Couldn't load your devices"
          loading={
            <View style={styles.list}>
              <SkeletonCard lines={4} />
              <SkeletonCard lines={4} />
            </View>
          }
          isEmpty={(list) => list.length === 0}
          empty={
            <EmptyState
              icon={Laptop}
              title="No devices yet"
              message="Start the Nexus agent on a laptop and it will show up here."
            />
          }>
          {(list) => (
            <View style={styles.list}>
              {sortDevices(list).map((device) => (
                <DeviceCard
                  key={device.id}
                  device={device}
                  now={now}
                  onPress={() =>
                    router.push({ pathname: '/device/[id]', params: { id: device.id } })
                  }
                />
              ))}
            </View>
          )}
        </QueryView>
      </Screen>
      <AskButton />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  list: {
    gap: spacing.md,
  },
});
