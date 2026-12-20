// NX-501: one card per laptop or phone: online or not, battery, CPU and RAM, live.

import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';

import { batteryLabel, machines, timeAgo } from './logic';
import type { LiveMode } from './live';
import type { DeviceSummary } from './types';
import { Banner, Button, colors, Screen, styles, Title } from './ui';

const MODE_LABEL: Record<LiveMode, string> = {
  connecting: 'Connecting…',
  live: 'Live',
  polling: 'Updating every 5 s',
  offline: 'Hub not reachable',
};

function Meter({ label, percent }: { label: string; percent: number }) {
  const tone = percent >= 90 ? colors.danger : percent >= 70 ? colors.warning : colors.accent;
  return (
    <View style={{ flex: 1, gap: 4 }} accessibilityLabel={`${label} ${Math.round(percent)} percent`}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={styles.muted}>{label}</Text>
        <Text style={styles.text}>{Math.round(percent)}%</Text>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.border }}>
        <View
          style={{ width: `${Math.min(100, percent)}%`, height: 6, borderRadius: 3, backgroundColor: tone }}
        />
      </View>
    </View>
  );
}

function DeviceCard({ device, onOpen }: { device: DeviceSummary; onOpen: () => void }) {
  const system = device.status?.system;
  const canOpen = device.kind === 'laptop';
  return (
    <Pressable
      onPress={canOpen ? onOpen : undefined}
      accessibilityRole={canOpen ? 'button' : undefined}
      accessibilityLabel={`${device.device_id}, ${device.online ? 'online' : 'offline'}`}
      accessibilityHint={canOpen ? 'Opens its task manager' : undefined}
      style={({ pressed }) => [styles.card, pressed && canOpen && { opacity: 0.85 }]}
    >
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={[styles.title, { fontSize: 20 }]}>{device.device_id}</Text>
        <View style={styles.row}>
          <View
            style={{
              width: 10,
              height: 10,
              borderRadius: 5,
              backgroundColor: device.online ? colors.good : colors.muted,
            }}
          />
          <Text style={styles.muted}>{device.online ? 'Online' : 'Offline'}</Text>
        </View>
      </View>
      <Text style={[styles.muted, { marginTop: 2 }]}>
        {device.kind} · last report {timeAgo(device.last_seen)}
      </Text>
      <Text style={[styles.text, { marginTop: 10 }]}>Battery: {batteryLabel(device)}</Text>
      {system ? (
        <View style={[styles.row, { marginTop: 10, gap: 16 }]}>
          <Meter label="CPU" percent={system.cpu_percent} />
          <Meter label="RAM" percent={system.ram_percent} />
        </View>
      ) : (
        <Text style={[styles.muted, { marginTop: 8 }]}>No report yet</Text>
      )}
      {canOpen ? (
        <Text style={[styles.muted, { marginTop: 10, color: colors.accent }]}>Task manager ›</Text>
      ) : null}
    </Pressable>
  );
}

export function DevicesScreen({
  devices,
  mode,
  error,
  onRefresh,
  onOpen,
  onForget,
}: {
  devices: DeviceSummary[];
  mode: LiveMode;
  error: string | null;
  onRefresh: () => void;
  onOpen: (deviceId: string) => void;
  onForget: () => void;
}) {
  const list = machines(devices);
  return (
    <Screen>
      <Title sub={MODE_LABEL[mode]}>Devices</Title>
      {error && mode !== 'live' ? <Banner text={error} tone="warning" /> : null}
      <FlatList
        data={list}
        keyExtractor={(d) => d.device_id}
        renderItem={({ item }) => <DeviceCard device={item} onOpen={() => onOpen(item.device_id)} />}
        refreshControl={<RefreshControl refreshing={false} onRefresh={onRefresh} />}
        ListEmptyComponent={
          <Text style={styles.muted}>
            No laptops yet. Pair one on the Legion with scripts\pair_device.py and start its agent.
          </Text>
        }
        ListFooterComponent={<Button label="Forget this hub" kind="plain" onPress={onForget} />}
      />
    </Screen>
  );
}
