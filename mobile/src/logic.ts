// Pure functions: no network, no storage, no React. Tested in src/__tests__/logic.test.ts.

import type {
  CommandResult,
  DeviceReport,
  DeviceSummary,
  HubCommand,
  LiveMessage,
  PhoneBatteryState,
  PhoneReport,
  ProcessInfo,
  StatusReport,
} from './types';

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

/** Where the phone agent sends its reports (Day 6). */
export function agentUrl(hubUrl: string): string {
  return hubUrl.replace(/^http/i, 'ws') + '/ws/agent';
}

export function isPhoneReport(report: DeviceReport | null | undefined): report is PhoneReport {
  return report?.type === 'phone_status';
}

/** The laptop's report, for screens that show CPU and processes. Null for a phone. */
export function laptopReport(device: DeviceSummary): StatusReport | null {
  return device.status && !isPhoneReport(device.status) ? device.status : null;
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

const PHONE_BATTERY_STATE: Record<PhoneBatteryState, string> = {
  charging: 'charging',
  full: 'full',
  not_charging: 'plugged in, not charging',
  unplugged: 'on battery',
  unknown: '',
};

export function batteryLabel(device: DeviceSummary): string {
  if (isPhoneReport(device.status)) {
    const phone = device.status.battery;
    if (!phone) return 'unknown';
    const parts = [`${Math.round(phone.percent)}%`, PHONE_BATTERY_STATE[phone.state]];
    if (phone.low_power_mode) parts.push('battery saver');
    return parts.filter(Boolean).join(' · ');
  }
  const battery = laptopReport(device)?.system.battery;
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

/** A map of the area around a place, from OpenStreetMap: free, no API key. */
export function osmEmbedUrl(latitude: number, longitude: number, spanDegrees = 0.01): string {
  const box = [
    longitude - spanDegrees,
    latitude - spanDegrees / 2,
    longitude + spanDegrees,
    latitude + spanDegrees / 2,
  ]
    .map((n) => n.toFixed(5))
    .join('%2C');
  const marker = `${latitude.toFixed(5)}%2C${longitude.toFixed(5)}`;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${box}&layer=mapnik&marker=${marker}`;
}

/** Opens the place in the phone's maps app (Android "geo:"), or in a browser on a laptop. */
export function mapsLink(latitude: number, longitude: number, web: boolean): string {
  const at = `${latitude.toFixed(6)},${longitude.toFixed(6)}`;
  return web
    ? `https://www.openstreetmap.org/?mlat=${latitude.toFixed(6)}&mlon=${longitude.toFixed(6)}#map=17/${at.replace(',', '/')}`
    : `geo:${at}?q=${at}`;
}

/** "Bengaluru area ±18 m" is not possible offline, so: "12.97160, 77.59460 · within 18 m". */
export function placeLabel(report: PhoneReport): string {
  const where = report.location;
  if (!where) return 'Location not shared yet';
  const accuracy = where.accuracy_m == null ? '' : ` · within ${Math.round(where.accuracy_m)} m`;
  return `${where.latitude.toFixed(5)}, ${where.longitude.toFixed(5)}${accuracy}`;
}

/** Android's battery numbers -> our report. level: 0..1, or -1 if unknown. */
export function phoneBattery(
  level: number,
  state: number,
  lowPower: boolean,
): PhoneReport['battery'] {
  if (level < 0) return null;
  // expo-battery's BatteryState: 0 unknown, 1 unplugged, 2 charging, 3 full, 4 not charging
  const states: PhoneBatteryState[] = ['unknown', 'unplugged', 'charging', 'full', 'not_charging'];
  return {
    percent: Math.min(100, Math.max(0, Math.round(level * 1000) / 10)),
    state: states[state] ?? 'unknown',
    low_power_mode: lowPower,
  };
}

/** What the phone does with a command from the hub, and its answer. Only "ring" is known. */
export function planCommand(command: HubCommand): { ringSeconds: number | null; result: CommandResult } {
  if (command.action === 'ring') {
    const seconds = Math.min(120, Math.max(5, Math.round(command.seconds ?? 30)));
    return {
      ringSeconds: seconds,
      result: { type: 'result', id: command.id, ok: true, message: `Ringing for ${seconds} s` },
    };
  }
  return {
    ringSeconds: null,
    result: {
      type: 'result',
      id: command.id,
      ok: false,
      message: `A phone cannot do ${JSON.stringify(command.action)}`,
    },
  };
}

export function formatMemory(mb: number): string {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}
