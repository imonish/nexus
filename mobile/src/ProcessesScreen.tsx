// NX-502: a laptop's task manager. Every process, sortable and searchable, with a Close
// button; plus buttons for the apps that laptop allows. Each action goes through the
// ConfirmSheet (PIN), and closing a process also through the hub's confirmation (NX-403).

import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';

import { HubClient, HubError } from './api';
import { ConfirmSheet, type ConfirmRequest } from './ConfirmSheet';
import { formatMemory, laptopReport, type SortKey, visibleProcesses } from './logic';
import type { StoredPin } from './storage';
import type { ActionResponse, DeviceSummary, ProcessInfo } from './types';
import { Banner, Button, colors, Screen, styles, Title } from './ui';

type Pending = { kind: 'kill'; response: ActionResponse } | { kind: 'open'; app: string };
type Notice = { text: string; tone: 'good' | 'danger' | 'warning' };

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'cpu', label: 'CPU' },
  { key: 'memory', label: 'Memory' },
  { key: 'name', label: 'Name' },
];

const errorText = (e: unknown) => (e instanceof HubError ? e.message : String(e));

export function ProcessesScreen({
  client,
  device,
  pin,
  onBack,
}: {
  client: HubClient;
  device: DeviceSummary;
  pin: StoredPin;
  onBack: () => void;
}) {
  const id = device.device_id;
  const [processes, setProcesses] = useState<ProcessInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState<SortKey>('cpu');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [asking, setAsking] = useState<number | null>(null); // PID waiting for the hub
  const [pending, setPending] = useState<Pending | null>(null);
  const [sheet, setSheet] = useState<ConfirmRequest | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setProcesses((await client.processes(id, 'cpu')).processes);
    } catch (e) {
      setNotice({ text: errorText(e), tone: 'danger' });
    } finally {
      setLoading(false);
    }
  }, [client, id]);

  useEffect(() => {
    load();
  }, [load]);

  const close = (process: ProcessInfo) => {
    setNotice(null);
    setAsking(process.pid);
    client
      .requestAction(id, { action: 'kill_process', pid: process.pid, name: process.name })
      .then((response) => {
        setPending({ kind: 'kill', response });
        setSheet({
          title: `Close ${process.name}?`,
          summary: response.summary,
          warning: 'It ends at once: unsaved work in it is lost.',
          confirmLabel: 'Close it',
          danger: true,
        });
      })
      .catch((e) => setNotice({ text: errorText(e), tone: 'danger' }))
      .finally(() => setAsking(null));
  };

  const openApp = (app: string) => {
    setNotice(null);
    setPending({ kind: 'open', app });
    setSheet({ title: `Open ${app}?`, summary: `Open ${app} on ${id}`, confirmLabel: 'Open' });
  };

  const finish = (result: ActionResponse) => {
    const ok = result.state === 'done';
    setNotice({ text: result.message || result.summary, tone: ok ? 'good' : 'danger' });
  };

  const confirm = async () => {
    if (!pending) return;
    try {
      if (pending.kind === 'kill') {
        finish(await client.confirm(pending.response.action_id));
        load();
      } else {
        finish(await client.requestAction(id, { action: 'open_app', app: pending.app }));
      }
    } catch (e) {
      const expired = e instanceof HubError && e.status === 410;
      setNotice({
        text: expired ? 'That took too long, so the hub cancelled it. Tap Close again.' : errorText(e),
        tone: 'danger',
      });
    }
    setSheet(null);
    setPending(null);
  };

  const cancel = () => {
    if (pending?.kind === 'kill') client.cancel(pending.response.action_id).catch(() => undefined);
    setSheet(null);
    setPending(null);
  };

  const apps = laptopReport(device)?.apps ?? [];
  const shown = visibleProcesses(processes, sort, search);

  return (
    <Screen>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Button label="‹ Devices" kind="plain" onPress={onBack} style={{ paddingHorizontal: 0 }} />
        <Button label="Refresh" kind="plain" onPress={load} busy={loading} style={{ paddingHorizontal: 0 }} />
      </View>
      <Title sub={`${device.online ? 'Online' : 'Offline'} · ${processes.length} processes`}>{id}</Title>
      {notice ? <Banner text={notice.text} tone={notice.tone} /> : null}
      {apps.length ? (
        <View style={[styles.row, { flexWrap: 'wrap', marginBottom: 12 }]}>
          {apps.map((app) => (
            <Button key={app} label={`Open ${app}`} onPress={() => openApp(app)} disabled={!device.online} style={{ minHeight: 36 }} />
          ))}
        </View>
      ) : null}
      <View style={[styles.row, { marginBottom: 10 }]}>
        {SORTS.map((s) => (
          <Pressable
            key={s.key}
            onPress={() => setSort(s.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: sort === s.key }}
            style={[styles.button, { minHeight: 36, borderWidth: 1, borderColor: sort === s.key ? colors.accent : colors.border }]}
          >
            <Text style={[styles.text, sort === s.key && { color: colors.accent }]}>{s.label}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder="Search by name or PID"
        placeholderTextColor={colors.muted}
        style={[styles.input, { marginBottom: 10 }]}
        accessibilityLabel="Search processes"
        autoCapitalize="none"
      />
      <FlatList
        data={shown}
        keyExtractor={(p) => String(p.pid)}
        refreshing={loading}
        onRefresh={load}
        initialNumToRender={20}
        renderItem={({ item }) => (
          <View style={[styles.row, { paddingVertical: 8, borderBottomWidth: 1, borderColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.text} numberOfLines={1}>{item.name}</Text>
              <Text style={styles.muted}>
                PID {item.pid} · CPU {item.cpu_percent.toFixed(1)}% · {formatMemory(item.memory_mb)}
              </Text>
            </View>
            <Button
              label="Close"
              kind="danger"
              onPress={() => close(item)}
              busy={asking === item.pid}
              disabled={!device.online || asking !== null}
              style={{ minHeight: 36 }}
            />
          </View>
        )}
        ListEmptyComponent={
          loading ? undefined : (
            <Text style={styles.muted}>{search ? 'Nothing matches.' : 'No processes.'}</Text>
          )
        }
      />
      <ConfirmSheet request={sheet} pin={pin} onConfirm={confirm} onCancel={cancel} />
    </Screen>
  );
}
