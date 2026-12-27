import type { Device } from '@/lib/api/types';

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** Laptops first (online before offline), then phones. */
export function sortDevices(devices: Device[]): Device[] {
  return [...devices].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'phone' ? 1 : -1;
    if (a.online !== b.online) return a.online ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/** The line under the greeting: "All three devices are awake." */
export function awakeSummary(devices: Device[] | undefined, live: boolean): string {
  if (!live) return 'Looking for your hub.';
  if (!devices) return 'Looking for your devices.';
  if (devices.length === 0) return 'No devices yet.';
  const awake = devices.filter((device) => device.online);
  if (devices.length === 1) return `${devices[0].name} is ${awake.length ? 'awake' : 'offline'}.`;
  if (awake.length === 0) return 'None of your devices is awake.';
  if (awake.length < devices.length)
    return `${awake.length} of ${devices.length} devices are awake.`;
  if (devices.length === 2) return 'Both devices are awake.';
  const count = WORDS[devices.length]?.toLowerCase() ?? String(devices.length);
  return `All ${count} devices are awake.`;
}

/** 7.75 → "07:45". */
export function clockText(hour: number): string {
  const minutes = Math.round(hour * 60) % 1440;
  const pad = (value: number) => value.toString().padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}
