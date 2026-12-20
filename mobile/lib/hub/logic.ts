// Pure helpers for talking to the Nexus hub: no network, no storage, no React.
// Tested in __tests__/hubLogic.test.ts and __tests__/phone.test.ts.

import type {
  CommandResult,
  DeviceReport,
  DeviceSummary,
  HubCommand,
  LiveMessage,
  PhoneBatteryState,
  PhoneReport,
  StatusReport,
} from './types';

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
      return [...devices.filter((d) => d.device_id !== message.device.device_id), message.device];
    case 'device_removed':
      return devices.filter((d) => d.device_id !== message.device_id);
    default:
      return devices;
  }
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
export function planCommand(command: HubCommand): {
  ringSeconds: number | null;
  result: CommandResult;
} {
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
