import { addDays, startOfDay, startOfWeek, toISODate } from '@/lib/dates';
import { formatINR, formatKcalRange } from '@/lib/format';

import type {
  AppInfo,
  AuditEntry,
  BasketItem,
  CheckIn,
  DailyReport,
  Device,
  Location,
  MealResult,
  ProcessInfo,
  ReceiptResult,
  Routine,
} from './types';

/** The phone running this app. The real hub knows it as `/devices/me`. */
export const PHONE_ID = 'phone';

/** The Windows process each openable app runs as, so opening one looks real in the task manager. */
export const APP_PROCESS_NAMES: Record<string, string> = {
  chrome: 'chrome.exe',
  vscode: 'Code.exe',
  spotify: 'Spotify.exe',
  terminal: 'WindowsTerminal.exe',
  explorer: 'explorer.exe',
  obs: 'obs64.exe',
};

export type MockState = {
  devices: Device[];
  processes: Record<string, ProcessInfo[]>;
  apps: AppInfo[];
  location: Location;
  basket: BasketItem[];
  routines: Routine[];
  checkins: CheckIn[];
  /** Reports for the earlier days of the current week. */
  pastDays: DailyReport[];
  sleepLastNight: number;
  audit: AuditEntry[];
};

/** What the hub "finds" in the pending lunch photo once it is processed. */
export const LUNCH_RESULT: MealResult = {
  items: [
    { name: 'Rice', portion: '1 cup' },
    { name: 'Dal', portion: '1 bowl' },
    { name: 'Paneer butter masala', portion: '1 bowl' },
    { name: 'Chapati', portion: '2' },
  ],
  kcal_min: 650,
  kcal_max: 780,
};

export const SAMPLE_MEALS: MealResult[] = [
  {
    items: [
      { name: 'Masala dosa', portion: '1' },
      { name: 'Filter coffee', portion: '1 cup' },
    ],
    kcal_min: 420,
    kcal_max: 520,
  },
  {
    items: [
      { name: 'Chicken biryani', portion: '1 plate' },
      { name: 'Raita', portion: '1 bowl' },
    ],
    kcal_min: 780,
    kcal_max: 950,
  },
  {
    items: [
      { name: 'Poha', portion: '1 bowl' },
      { name: 'Banana', portion: '1' },
    ],
    kcal_min: 330,
    kcal_max: 410,
  },
];

export const SAMPLE_RECEIPTS: Omit<ReceiptResult, 'date'>[] = [
  { amount: 349, currency: 'INR', merchant: 'Corner Café', category: 'Food & drinks' },
  { amount: 1899, currency: 'INR', merchant: 'City Electronics', category: 'Shopping' },
  { amount: 120, currency: 'INR', merchant: 'Metro card top-up', category: 'Transport' },
];

const LEGION_PROCESSES: ProcessInfo[] = [
  { pid: 18244, name: 'ollama.exe', cpu_percent: 11.6, mem_mb: 5120 },
  { pid: 9120, name: 'chrome.exe', cpu_percent: 8.4, mem_mb: 1840 },
  { pid: 14512, name: 'Code.exe', cpu_percent: 5.1, mem_mb: 980 },
  { pid: 20196, name: 'obs64.exe', cpu_percent: 4.7, mem_mb: 530 },
  { pid: 7788, name: 'python.exe', cpu_percent: 3.2, mem_mb: 410 },
  { pid: 11032, name: 'msedge.exe', cpu_percent: 2.1, mem_mb: 640 },
  { pid: 16620, name: 'Spotify.exe', cpu_percent: 1.4, mem_mb: 310 },
  { pid: 12904, name: 'Discord.exe', cpu_percent: 0.9, mem_mb: 420 },
  { pid: 4410, name: 'explorer.exe', cpu_percent: 0.6, mem_mb: 180 },
  { pid: 3568, name: 'nvcontainer.exe', cpu_percent: 0.5, mem_mb: 95 },
  { pid: 15336, name: 'WindowsTerminal.exe', cpu_percent: 0.4, mem_mb: 120 },
  { pid: 8852, name: 'steam.exe', cpu_percent: 0.3, mem_mb: 250 },
];

const YOGA_PROCESSES: ProcessInfo[] = [
  { pid: 6120, name: 'chrome.exe', cpu_percent: 4.2, mem_mb: 1210 },
  { pid: 9932, name: 'Notion.exe', cpu_percent: 1.1, mem_mb: 380 },
  { pid: 7404, name: 'Spotify.exe', cpu_percent: 0.8, mem_mb: 290 },
  { pid: 10212, name: 'WhatsApp.exe', cpu_percent: 0.6, mem_mb: 260 },
  { pid: 3320, name: 'explorer.exe', cpu_percent: 0.5, mem_mb: 150 },
  { pid: 5016, name: 'OneDrive.exe', cpu_percent: 0.3, mem_mb: 110 },
];

/** Earlier days of this week: [kcal min, kcal max, spent ₹, sleep h, check-ins done, total]. */
const PAST_DAY_NUMBERS: [number, number, number, number, number, number][] = [
  [1650, 1900, 320, 7.2, 4, 4],
  [1820, 2100, 1240, 6.5, 2, 3],
  [1540, 1780, 180, 7.8, 4, 4],
  [1900, 2250, 560, 6.1, 2, 3],
  [1710, 1960, 90, 7.0, 3, 4],
  [2050, 2400, 2100, 8.2, 2, 3],
];

export function summarizeDay(day: Omit<DailyReport, 'summary' | 'date'>): string {
  const parts: string[] = [];
  if (day.checkins_total > 0) {
    parts.push(`${day.checkins_done} of ${day.checkins_total} check-ins done`);
  }
  if (day.kcal_max > 0) parts.push(`about ${formatKcalRange(day.kcal_min, day.kcal_max)}`);
  parts.push(day.spent > 0 ? `${formatINR(day.spent)} spent` : 'nothing spent');
  if (day.sleep_hours !== null) parts.push(`${day.sleep_hours} h of sleep`);
  const text = parts.join(', ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/**
 * The demo dataset from the brief, with times relative to `now` so that
 * "last seen" and "today" always look fresh.
 */
export function createSeed(now: Date): MockState {
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  // Earlier today / this week, but never before midnight / Monday.
  const clampAfter = (floor: Date, minutes: number) =>
    new Date(Math.max(floor.getTime() + 60_000, now.getTime() - minutes * 60_000)).toISOString();
  const earlierToday = (minutes: number) => clampAfter(startOfDay(now), minutes);
  const earlierThisWeek = (minutes: number) => clampAfter(startOfWeek(now), minutes);
  const todayAt = (time: string) => {
    const [hours, minutes] = time.split(':').map(Number);
    const date = startOfDay(now);
    date.setHours(hours, minutes);
    return date;
  };
  const today = toISODate(now);

  const devices: Device[] = [
    {
      id: 'legion',
      name: 'Legion',
      kind: 'laptop',
      online: true,
      battery: { percent: 82, charging: true },
      cpu_percent: 23,
      ram_percent: 61,
      uptime_s: 3 * 86_400 + 4 * 3_600 + 12 * 60,
      last_seen: ago(0),
    },
    {
      id: 'yoga',
      name: 'Yoga',
      kind: 'laptop',
      online: true,
      battery: { percent: 46, charging: false },
      cpu_percent: 9,
      ram_percent: 48,
      uptime_s: 5 * 3_600 + 12 * 60,
      last_seen: ago(1),
    },
    {
      id: PHONE_ID,
      name: 'My phone',
      kind: 'phone',
      online: true,
      battery: { percent: 67, charging: false },
      cpu_percent: null,
      ram_percent: null,
      uptime_s: null,
      last_seen: ago(0),
    },
  ];

  const basket: BasketItem[] = [
    { id: 'b_lunch', kind: 'meal', status: 'pending', created_at: earlierToday(6) },
    {
      id: 'b_note_book',
      kind: 'note',
      status: 'processed',
      created_at: earlierToday(95),
      text: 'Return the deep learning book to the library by Friday.',
    },
    {
      id: 'b_cafe',
      kind: 'receipt',
      status: 'processed',
      created_at: earlierToday(190),
      result: {
        amount: 180,
        currency: 'INR',
        merchant: 'Corner Café',
        date: today,
        category: 'Food & drinks',
      },
    },
    {
      id: 'b_breakfast',
      kind: 'meal',
      status: 'processed',
      created_at: earlierToday(300),
      result: {
        items: [
          { name: 'Idli', portion: '3 pieces' },
          { name: 'Sambar', portion: '1 bowl' },
          { name: 'Coconut chutney', portion: '2 tbsp' },
        ],
        kcal_min: 380,
        kcal_max: 460,
      },
    },
    {
      id: 'b_note_bike',
      kind: 'note',
      status: 'processed',
      created_at: earlierThisWeek(30 * 60),
      text: 'Service the bike on Saturday: chain is noisy and the front brake feels soft.',
    },
    {
      id: 'b_note_mom',
      kind: 'note',
      status: 'processed',
      created_at: earlierThisWeek(44 * 60),
      text: 'Call Amma about Pongal plans and book the train tickets early.',
    },
    {
      id: 'b_note_idea',
      kind: 'note',
      status: 'processed',
      created_at: earlierThisWeek(26 * 60),
      text: 'Project idea: group receipts by merchant with embeddings, then chart monthly spend.',
    },
    {
      id: 'b_groceries',
      kind: 'receipt',
      status: 'processed',
      created_at: earlierThisWeek(51 * 60),
      result: {
        amount: 1240,
        currency: 'INR',
        merchant: 'FreshMart',
        date: toISODate(addDays(now, -2)),
        category: 'Groceries',
      },
    },
  ];

  const routines: Routine[] = [
    {
      id: 'r_wake',
      title: 'Wake up & drink water',
      time: '06:30',
      days: [0, 1, 2, 3, 4, 5, 6],
      ask_checkin: true,
    },
    { id: 'r_gym', title: 'Gym', time: '07:00', days: [1, 3, 5], ask_checkin: true },
    {
      id: 'r_vitamins',
      title: 'Take vitamins',
      time: '09:00',
      days: [0, 1, 2, 3, 4, 5, 6],
      ask_checkin: true,
    },
    {
      id: 'r_study',
      title: 'Study: ML course',
      time: '19:00',
      days: [1, 2, 3, 4, 5, 6],
      ask_checkin: true,
    },
    {
      id: 'r_sleep',
      title: 'Phone away, sleep by 23:30',
      time: '23:00',
      days: [0, 1, 2, 3, 4, 5, 6],
      ask_checkin: false,
    },
  ];

  // Today's check-ins: earlier routines are answered, the study session is still open.
  const presetAnswers: Record<string, 'yes' | 'no'> = {
    r_wake: 'yes',
    r_gym: 'no',
    r_vitamins: 'yes',
  };
  const checkins: CheckIn[] = routines
    .filter((routine) => routine.ask_checkin && routine.days.includes(now.getDay()))
    .map((routine) => {
      const due = todayAt(routine.time);
      const preset = presetAnswers[routine.id];
      const answered = preset !== undefined && due.getTime() + 10 * 60_000 < now.getTime();
      return {
        id: `c_${routine.id}_${today}`,
        routine_id: routine.id,
        date: today,
        answer: answered ? preset : null,
        answered_at: answered ? new Date(due.getTime() + 10 * 60_000).toISOString() : undefined,
      };
    });

  const weekStart = startOfWeek(now);
  const pastDays: DailyReport[] = [];
  for (let offset = 0; addDays(weekStart, offset) < startOfDay(now); offset += 1) {
    const [kcalMin, kcalMax, spent, sleep, done, total] =
      PAST_DAY_NUMBERS[offset % PAST_DAY_NUMBERS.length];
    const day = {
      kcal_min: kcalMin,
      kcal_max: kcalMax,
      spent,
      sleep_hours: sleep,
      checkins_done: done,
      checkins_total: total,
    };
    pastDays.push({
      date: toISODate(addDays(weekStart, offset)),
      summary: summarizeDay(day),
      ...day,
    });
  }

  const audit: AuditEntry[] = [
    {
      id: 'a15',
      at: ago(12),
      device_name: 'Legion',
      action: 'Closed Spotify',
      status: 'done',
      by: 'You',
    },
    {
      id: 'a14',
      at: ago(48),
      device_name: 'Legion',
      action: 'Opened VS Code',
      status: 'done',
      by: 'Assistant',
    },
    {
      id: 'a13',
      at: ago(95),
      device_name: 'My phone',
      action: 'Rang phone',
      status: 'done',
      by: 'You',
    },
    {
      id: 'a12',
      at: ago(180),
      device_name: 'Yoga',
      action: 'Locked screen',
      status: 'done',
      by: 'You',
    },
    {
      id: 'a11',
      at: ago(300),
      device_name: 'Legion',
      action: 'Ran scene: Focus',
      status: 'done',
      by: 'Routine',
    },
    {
      id: 'a10',
      at: ago(420),
      device_name: 'Legion',
      action: 'Closed Discord',
      status: 'failed',
      by: 'Assistant',
    },
    {
      id: 'a09',
      at: ago(540),
      device_name: 'Yoga',
      action: 'Opened Chrome',
      status: 'done',
      by: 'You',
    },
    {
      id: 'a08',
      at: ago(1_320),
      device_name: 'Legion',
      action: 'Shut down (cancelled)',
      status: 'failed',
      by: 'You',
    },
    {
      id: 'a07',
      at: ago(1_560),
      device_name: 'Legion',
      action: 'Closed OBS Studio',
      status: 'done',
      by: 'You',
    },
    {
      id: 'a06',
      at: ago(1_740),
      device_name: 'My phone',
      action: 'Rang phone',
      status: 'done',
      by: 'Assistant',
    },
    {
      id: 'a05',
      at: ago(1_920),
      device_name: 'Yoga',
      action: 'Ran scene: Night',
      status: 'done',
      by: 'Routine',
    },
    {
      id: 'a04',
      at: ago(2_880),
      device_name: 'Legion',
      action: 'Opened Spotify',
      status: 'done',
      by: 'Assistant',
    },
    {
      id: 'a03',
      at: ago(3_060),
      device_name: 'Legion',
      action: 'Closed Chrome',
      status: 'done',
      by: 'You',
    },
    {
      id: 'a02',
      at: ago(3_240),
      device_name: 'Yoga',
      action: 'Locked screen',
      status: 'done',
      by: 'Routine',
    },
    {
      id: 'a01',
      at: ago(3_420),
      device_name: 'Legion',
      action: 'Opened Terminal',
      status: 'done',
      by: 'You',
    },
  ];

  return {
    devices,
    processes: { legion: LEGION_PROCESSES, yoga: YOGA_PROCESSES },
    apps: [
      { id: 'chrome', name: 'Chrome' },
      { id: 'vscode', name: 'VS Code' },
      { id: 'spotify', name: 'Spotify' },
      { id: 'terminal', name: 'Terminal' },
      { id: 'explorer', name: 'File Explorer' },
      { id: 'obs', name: 'OBS Studio' },
    ],
    // T. Nagar, Chennai.
    location: { lat: 13.0418, lng: 80.2341, accuracy_m: 18, updated_at: ago(2) },
    basket,
    routines,
    checkins,
    pastDays,
    sleepLastNight: 7.1,
    audit,
  };
}
