import type { Device } from '@/lib/api/types';
import { formatUptime, phoneLabel, timeAgo } from '@/lib/format';

/** "Charging", "On battery", or "No battery" for a desktop computer. */
export function powerText(device: Device): string {
  if (!device.battery) return 'No battery';
  return device.battery.charging ? 'Charging' : 'On battery';
}

/** The small text under a device: its load, or what a phone can say about itself. */
export function deviceLines(device: Device, ownId: string | null, now: Date): string[] {
  if (!device.online) return ['Offline', `Seen ${timeAgo(device.last_seen, now)}`];
  if (device.cpu_percent === null && device.ram_percent === null) {
    return [powerText(device), device.kind === 'phone' ? phoneLabel(device.id, ownId) : 'Online'];
  }
  const lines: string[] = [];
  if (device.cpu_percent !== null) lines.push(`CPU ${Math.round(device.cpu_percent)}%`);
  if (device.ram_percent !== null) lines.push(`RAM ${Math.round(device.ram_percent)}%`);
  return lines;
}

/** "Charging, up 3 d 4 h", for the facts under the big number. */
export function deviceFact(device: Device, ownId: string | null, now: Date): string {
  if (!device.online) return `Offline, last seen ${timeAgo(device.last_seen, now)}`;
  const up =
    device.uptime_s !== null
      ? `up ${formatUptime(device.uptime_s)}`
      : device.kind === 'phone'
        ? phoneLabel(device.id, ownId).toLowerCase()
        : 'online';
  return `${powerText(device)}, ${up}`;
}

/** Everything about a device in one sentence, for a screen reader. */
export function spokenDevice(device: Device): string {
  const parts = [device.name, device.kind, device.online ? 'online' : 'offline'];
  if (device.battery) {
    const charging = device.battery.charging ? ', charging' : '';
    parts.push(`battery ${Math.round(device.battery.percent)} percent${charging}`);
  }
  if (device.cpu_percent !== null) parts.push(`CPU ${Math.round(device.cpu_percent)} percent`);
  if (device.ram_percent !== null) parts.push(`memory ${Math.round(device.ram_percent)} percent`);
  return parts.join(', ');
}
