/**
 * Formatting helpers. They are written by hand (no Intl) so they give the same
 * result on every phone, whatever its language settings.
 */

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function greetingFor(date: Date): string {
  const hour = date.getHours();
  if (hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 22) return 'Good evening';
  return 'Good night';
}

/** "This phone" only for the phone this app is paired as; any other phone is just "Phone". */
export function phoneLabel(deviceId: string, ownId: string | null): string {
  return deviceId === ownId ? 'This phone' : 'Phone';
}

/** "just now", "4 min ago", "3 h ago", "yesterday", "5 days ago". */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const diffMs = Math.max(0, now.getTime() - new Date(iso).getTime());
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

function pad2(value: number): string {
  return value.toString().padStart(2, '0');
}

/** 24-hour clock, e.g. "18:05". */
export function formatClock(iso: string): string {
  const date = new Date(iso);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** "45 s", "2 min": how long until the PIN pad opens again. Rounded up, so never too early. */
export function formatWait(seconds: number): string {
  return seconds <= 90 ? `${seconds} s` : `${Math.ceil(seconds / 60)} min`;
}

/** "Saturday, 19 Dec". */
export function formatDayLabel(date: Date): string {
  return `${DAYS[date.getDay()]}, ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** "19 Dec". */
export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** Indian digit grouping: 1240 → "1,240", 125000 → "1,25,000". */
export function formatNumber(value: number): string {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? '-' : '';
  const digits = Math.abs(rounded).toString();
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${lastThree}` : lastThree;
  return `${sign}${grouped}`;
}

/** 125000 → "₹1,25,000". */
export function formatINR(amount: number): string {
  const text = formatNumber(amount);
  return text.startsWith('-') ? `-₹${text.slice(1)}` : `₹${text}`;
}

/** "1,030–1,240 kcal". */
export function formatKcalRange(min: number, max: number): string {
  return `${formatNumber(min)}–${formatNumber(max)} kcal`;
}

/** Middle of a calorie estimate, rounded to 10: (1030, 1240) → "~1,140". */
export function formatKcalEstimate(min: number, max: number): string {
  return `~${formatNumber(Math.round((min + max) / 20) * 10)}`;
}

/** 273_600 → "3 d 4 h", 18_720 → "5 h 12 m". */
export function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} m`;
  return `${minutes} m`;
}

/** 980 → "980 MB", 1840 → "1.8 GB", 15_360 → "15 GB". */
export function formatMemory(megabytes: number): string {
  if (megabytes < 1024) return `${Math.round(megabytes)} MB`;
  const gigabytes = megabytes / 1024;
  return `${gigabytes >= 10 ? Math.round(gigabytes) : Number(gigabytes.toFixed(1))} GB`;
}

/** 8.43 → "8.4%", 23.6 → "24%": a decimal only where it changes the picture. */
export function formatCpu(percent: number): string {
  return `${percent < 10 ? Number(percent.toFixed(1)) : Math.round(percent)}%`;
}

/** 7_400 → "0:07", 75_000 → "1:15". For voice messages and the recording timer. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1_000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
}
