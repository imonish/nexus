// NX-501: one card per laptop or phone: online or not, battery, CPU and RAM, live.
// Day 6: a phone gets its own card (PhoneCard: battery, map, Ring), and when this app is the
// phone agent, a line at the top says what the phone is sharing.

import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';

import type { HubClient } from './api';
import type { BackgroundState } from './background';
import { batteryLabel, isPhoneReport, laptopReport, machines, timeAgo } from './logic';
import type { LiveMode } from './live';
import type { AgentState } from './phoneAgent';
import { PhoneCard } from './PhoneCard';
import type { StoredPin } from './storage';
import type { DeviceSummary } from './types';
import { Banner, Button, colors, Screen, styles, Title } from './ui';

export interface AgentInfo {
  state: AgentState;
  locationAllowed: boolean | null;
  background: BackgroundState | null;
}

const BACKGROUND_LABEL: Record<BackgroundState, string> = {
  on: 'reports every ~15 min when the app is closed',
  'needs-own-build': 'no reports when the app is closed (needs our own app build, not Expo Go)',
  'not-allowed': 'Android does not allow background reports for this app',
  web: '',
};

function AgentLine({ agent }: { agent: AgentInfo }) {
  const link =
    agent.state === 'connected'
      ? 'reporting to the hub'
      : agent.state === 'connecting'
        ? 'connecting…'
        : 'hub not reachable';
  const place =
    agent.locationAllowed === null ? '' : agent.locationAllowed ? 'location on' : 'location off';
  const background = agent.background ? BACKGROUND_LABEL[agent.background] : '';
  return (
    <Text style={[styles.muted, { marginBottom: 12 }]}>
      This phone: {[link, place, background].filter(Boolean).join(' · ')}
    </Text>
  );
}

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
  const system = laptopReport(device)?.system;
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
  client,
  pin,
  selfId,
  agent,
}: {
  devices: DeviceSummary[];
  mode: LiveMode;
  error: string | null;
  onRefresh: () => void;
  onOpen: (deviceId: string) => void;
  onForget: () => void;
  client: HubClient;
  pin: StoredPin;
  selfId: string;
  agent: AgentInfo | null;
}) {
  const list = machines(devices);
  return (
    <Screen>
      <Title sub={MODE_LABEL[mode]}>Devices</Title>
      {error && mode !== 'live' ? <Banner text={error} tone="warning" /> : null}
      <FlatList
        data={list}
        keyExtractor={(d) => d.device_id}
        ListHeaderComponent={agent ? <AgentLine agent={agent} /> : undefined}
        renderItem={({ item }) =>
          item.kind === 'phone' ? (
            <PhoneCard
              device={item}
              report={isPhoneReport(item.status) ? item.status : null}
              client={client}
              pin={pin}
              isThisPhone={item.device_id === selfId}
            />
          ) : (
            <DeviceCard device={item} onOpen={() => onOpen(item.device_id)} />
          )
        }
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
