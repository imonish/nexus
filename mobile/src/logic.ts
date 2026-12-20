// Pure functions: no network, no storage, no React. Tested in src/__tests__/logic.test.ts.

import type { DeviceSummary, LiveMessage, ProcessInfo } from './types';

export type SortKey = 'cpu' | 'memory' | 'name';

/** "http://legion:8000/" -> "http://legion:8000". Null if it is not an http(s) address. */
export function normalizeHubUrl(input: string): string | null {
  const url = input.trim().replace(/\/+$/, '');
  return /^https?:\/\/[^\s/]+$/i.test(url) ? url : null;
}

/** The live WebSocket address for a hub: http -> ws, https -> wss. */
export function liveUrl(hubUrl: string): string {
  return hubUrl.replace(/^http/i, 'ws') + '/ws/live';
}

/** "3 s ago", "4 min ago", "2 h ago", "3 days ago". */
export function timeAgo(iso: string | null, now: Date = new Date()): string {
  if (!iso) return 'never';
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} days ago`;
}

export function batteryLabel(device: DeviceSummary): string {
  const battery = device.status?.system.battery;
  if (!battery) return device.status ? 'no battery' : '–';
  const percent = `${Math.round(battery.percent)}%`;
  if (battery.plugged_in) return `${percent} · plugged in`;
  return battery.minutes_left == null
    ? `${percent} · on battery`
    : `${percent} · ${battery.minutes_left} min left`;
}

/** Laptops and phones get a card; "app" devices are clients like this app, not machines. */
export function machines(devices: DeviceSummary[]): DeviceSummary[] {
  return devices
    .filter((device) => device.kind !== 'app')
    .sort((a, b) => Number(b.online) - Number(a.online) || a.device_id.localeCompare(b.device_id));
}

/** Apply one live message to the device list, without changing the old list. */
export function applyLiveMessage(devices: DeviceSummary[], message: LiveMessage): DeviceSummary[] {
  switch (message.type) {
    case 'snapshot':
      return message.devices;
    case 'status':
      return devices.map((d) =>
        d.device_id === message.device_id
          ? { ...d, online: true, status: message.status, last_seen: message.received_at }
          : d,
      );
    case 'presence':
      return devices.map((d) =>
        d.device_id === message.device_id ? { ...d, online: message.online } : d,
      );
    case 'device_added':
      return [
        ...devices.filter((d) => d.device_id !== message.device.device_id),
        message.device,
      ];
    case 'device_removed':
      return devices.filter((d) => d.device_id !== message.device_id);
    default:
      return devices;
  }
}

/** Filter by name or PID, then sort like the hub does. */
export function visibleProcesses(
  processes: ProcessInfo[],
  sort: SortKey,
  search: string,
): ProcessInfo[] {
  const query = search.trim().toLowerCase();
  const found = query
    ? processes.filter((p) => p.name.toLowerCase().includes(query) || String(p.pid) === query)
    : processes;
  const sorted = [...found];
  if (sort === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name) || a.pid - b.pid);
  else if (sort === 'memory') sorted.sort((a, b) => b.memory_mb - a.memory_mb);
  else sorted.sort((a, b) => b.cpu_percent - a.cpu_percent || b.memory_mb - a.memory_mb);
  return sorted;
}

/** A PIN is 4 to 8 digits. Returns the problem, or null when it is fine. */
export function pinProblem(pin: string): string | null {
  if (!/^\d+$/.test(pin)) return 'Use digits only';
  if (pin.length < 4) return 'Use at least 4 digits';
  if (pin.length > 8) return 'Use at most 8 digits';
  if (/^(\d)\1+$/.test(pin)) return 'Do not repeat one digit';
  return null;
}

export function formatMemory(mb: number): string {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}
