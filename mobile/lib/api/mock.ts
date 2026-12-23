import { addDays, fromISODate, isSameDay, startOfDay, startOfWeek, toISODate } from '@/lib/dates';
import { formatINR, formatNumber } from '@/lib/format';
import { friendlyProcessName } from '@/lib/processes';

import type { ApiClient } from './client';
import { ApiError } from './errors';
import {
  APP_PROCESS_NAMES,
  createSeed,
  LUNCH_RESULT,
  PHONE_ID,
  SAMPLE_MEALS,
  SAMPLE_RECEIPTS,
  summarizeDay,
  type MockState,
} from './mock-data';
import {
  isMealResult,
  isReceiptResult,
  type ActionRequest,
  type ActionResult,
  type ActionType,
  type AppInfo,
  type AssistantReply,
  type AuditEntry,
  type BasketItem,
  type BasketPatch,
  type BasketRange,
  type CheckIn,
  type DailyReport,
  type Device,
  type HealthResponse,
  type Location,
  type MealResult,
  type NoteSearchHit,
  type Page,
  type PlaceEvent,
  type PairRequest,
  type PairResponse,
  type PhoneStatusUpdate,
  type ProcessInfo,
  type ReceiptResult,
  type Routine,
  type RoutineInput,
  type SceneInfo,
  type UploadFile,
  type WeeklyReport,
  type WsServerEvent,
} from './types';
import { backoffDelay, type RealtimeHandlers, type Unsubscribe } from './ws';

/** Simulated WebSocket: battery and CPU drift this often. */
const DRIFT_INTERVAL_MS = 5_000;
/** The seeded pending photo becomes "processed" this long after start. */
const SEED_PROCESSING_MS = 20_000;
const UPLOAD_PROCESSING_MS = 6_000;
const ACTION_RUN_MS = 1_500;
const RESTART_AFTER_SHUTDOWN_MS = 45_000;
/** Risky actions wait for the user to confirm with their PIN. A scene only opens things. */
const NEEDS_CONFIRMATION: readonly ActionType[] = ['close_app', 'lock', 'shutdown'];

const DEMO_SCENES: readonly SceneInfo[] = [
  { id: 'home', steps: ['Open VS Code', 'Open Chrome', 'Play music'] },
  { id: 'focus', steps: ['Pause the music', 'Open VS Code'] },
  { id: 'movie', steps: ['Open Chrome'] },
  { id: 'sleep', steps: ['Play rain sounds'] },
];

/** One open "socket": it only hears events while live, like a real connection. */
type Subscriber = {
  handlers: RealtimeHandlers;
  live: boolean;
  timer: ReturnType<typeof setTimeout> | null;
};

type MockAction = {
  result: ActionResult;
  deviceId: string;
  request: ActionRequest;
  by: string;
};

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/** Hands out copies, so screens can never mutate the mock "database" by accident. */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Fake network latency: 300–800 ms by default, as the brief asks. */
function latency(min = 300, max = 800): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, randomBetween(min, max)));
}

/** Small deterministic random generator, so an old week always shows the same numbers. */
/** A tiny stand-in for embeddings, so demo search feels like search by meaning. */
const RELATED_WORDS: Record<string, string[]> = {
  car: ['bike', 'service', 'brake', 'chain'],
  vehicle: ['bike', 'service'],
  repair: ['service', 'brake', 'chain', 'noisy'],
  mom: ['amma', 'call'],
  mother: ['amma'],
  family: ['amma', 'pongal'],
  travel: ['train', 'tickets', 'book'],
  trip: ['train', 'tickets'],
  holiday: ['pongal', 'train'],
  library: ['book', 'return'],
  reading: ['book'],
  ai: ['embeddings', 'deep', 'learning'],
  ml: ['embeddings', 'deep', 'learning'],
  money: ['spend', 'receipts'],
  expenses: ['spend', 'receipts', 'merchant'],
  deadline: ['friday', 'saturday', 'early'],
};

const VOICE_TRANSCRIPTS = [
  "How's my Legion doing?",
  'Close Spotify on Legion',
  'What did I eat today?',
  'How much did I spend this week?',
] as const;

function seededRandom(seedText: string): () => number {
  let seed = 0;
  for (const char of seedText) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function stringParam(request: ActionRequest, key: string): string | undefined {
  const value = request.params?.[key];
  return typeof value === 'string' ? value : undefined;
}

function describeAction(device: Device, request: ActionRequest, tense: 'future' | 'past'): string {
  const app = stringParam(request, 'name') ?? stringParam(request, 'app_id') ?? 'the app';
  const sceneId = stringParam(request, 'scene') ?? 'focus';
  const scene = sceneId.charAt(0).toUpperCase() + sceneId.slice(1);
  const past = tense === 'past';
  switch (request.type) {
    case 'close_app':
      return `${past ? 'Closed' : 'Close'} ${friendlyProcessName(app)} on ${device.name}`;
    case 'open_app':
      return `${past ? 'Opened' : 'Open'} ${app} on ${device.name}`;
    case 'ring':
      return `${past ? 'Rang' : 'Ring'} ${device.name}`;
    case 'lock':
      return `${past ? 'Locked' : 'Lock'} ${device.name}`;
    case 'shutdown':
      return `Shut down ${device.name}`;
    case 'scene':
      return `${past ? 'Ran' : 'Run'} the ${scene} scene on ${device.name}`;
  }
}

function validateRoutine(input: RoutineInput): RoutineInput {
  const title = input.title.trim();
  if (!title) throw new ApiError('validation_error', 'Give the routine a name.', 422);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) {
    throw new ApiError('validation_error', 'Pick a time like 07:30.', 422);
  }
  const days = [...new Set(input.days)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  if (days.length === 0) throw new ApiError('validation_error', 'Pick at least one day.', 422);
  return { ...input, title, days: days.sort((a, b) => a - b) };
}

/**
 * An in-memory stand-in for the hub. It implements the same `ApiClient`
 * interface as the real HTTP client, and also plays the WebSocket's role
 * through `subscribe()`.
 */
class MockHub implements ApiClient {
  readonly mode = 'mock' as const;

  private readonly state: MockState;
  private readonly subscribers = new Set<Subscriber>();
  private readonly actions = new Map<string, MockAction>();
  private voiceTurn = 0;
  private driftTimer: ReturnType<typeof setInterval> | null = null;
  private sequence = 0;

  constructor() {
    this.state = createSeed(new Date());
    for (const item of this.state.basket) {
      if (item.status === 'pending') this.processLater(item.id, SEED_PROCESSING_MS, LUNCH_RESULT);
    }
  }

  // --- Simulated WebSocket ---------------------------------------------------

  subscribe(handlers: RealtimeHandlers): Unsubscribe {
    const subscriber: Subscriber = { handlers, live: false, timer: null };
    this.subscribers.add(subscriber);
    handlers.onStatus('connecting');
    this.connectLater(subscriber, randomBetween(300, 700));
    this.driftTimer ??= setInterval(() => this.drift(), DRIFT_INTERVAL_MS);
    return () => {
      if (subscriber.timer) clearTimeout(subscriber.timer);
      this.subscribers.delete(subscriber);
      if (this.subscribers.size === 0 && this.driftTimer) {
        clearInterval(this.driftTimer);
        this.driftTimer = null;
      }
    };
  }

  /**
   * Demo helper for More → "Simulate a dropped connection". Every connection
   * goes offline and misses events, then comes back after the same waits the
   * real socket uses when its first retry fails too (1 s + 2 s).
   */
  simulateDrop(): void {
    for (const subscriber of this.subscribers) {
      subscriber.live = false;
      subscriber.handlers.onStatus('reconnecting');
      this.connectLater(subscriber, backoffDelay(0) + backoffDelay(1));
    }
  }

  private connectLater(subscriber: Subscriber, delayMs: number): void {
    if (subscriber.timer) clearTimeout(subscriber.timer);
    subscriber.timer = setTimeout(() => {
      subscriber.timer = null;
      subscriber.live = true;
      subscriber.handlers.onStatus('connected');
    }, delayMs);
  }

  private emit(event: WsServerEvent): void {
    for (const subscriber of this.subscribers) {
      if (subscriber.live) subscriber.handlers.onEvent(copy(event));
    }
  }

  private nextId(prefix: string): string {
    this.sequence += 1;
    return `${prefix}_${Date.now().toString(36)}${this.sequence}`;
  }

  private drift(): void {
    const now = new Date().toISOString();
    for (const device of this.state.devices) {
      if (!device.online) continue;
      if (device.battery) {
        const { percent, charging } = device.battery;
        const step = Math.random() < 0.5 ? 1 : 0;
        device.battery = {
          percent: clamp(percent + (charging ? step : -step), 1, 100),
          charging,
        };
      }
      if (device.cpu_percent !== null) {
        device.cpu_percent = round1(clamp(device.cpu_percent + randomBetween(-9, 9), 2, 97));
      }
      if (device.ram_percent !== null) {
        device.ram_percent = round1(clamp(device.ram_percent + randomBetween(-2.5, 2.5), 20, 92));
      }
      if (device.uptime_s !== null) device.uptime_s += DRIFT_INTERVAL_MS / 1000;
      device.last_seen = now;
      this.emit({ type: 'device_status', data: device });
    }
  }

  private processLater(itemId: string, delayMs: number, result: MealResult | ReceiptResult): void {
    setTimeout(() => {
      const item = this.state.basket.find((entry) => entry.id === itemId);
      if (!item || item.status !== 'pending') return;
      item.status = 'processed';
      item.result = result;
      this.emit({ type: 'basket_update', data: item });
    }, delayMs);
  }

  private findDevice(deviceId: string): Device {
    const device = this.state.devices.find((entry) => entry.id === deviceId);
    if (!device) throw new ApiError('not_found', 'The hub does not know that device.', 404);
    return device;
  }

  // --- Pairing ---------------------------------------------------------------

  async health(): Promise<HealthResponse> {
    await latency(150, 300);
    return { status: 'ok', version: 'demo' };
  }

  async pair(body: PairRequest): Promise<PairResponse> {
    await latency();
    if (!/^\d{6}$/.test(body.code)) {
      throw new ApiError('invalid_code', 'Pairing codes have 6 digits.', 400);
    }
    // Lets the demo show the wrong-code path.
    if (body.code === '000000') {
      throw new ApiError(
        'invalid_code',
        "That code didn't work. Codes expire after a few minutes, so get a new one from the hub.",
        400,
      );
    }
    return { token: 'demo-token', device_id: PHONE_ID };
  }

  // --- Devices & actions -----------------------------------------------------

  async getDevices(): Promise<Device[]> {
    await latency();
    return copy(this.state.devices);
  }

  async getProcesses(deviceId: string): Promise<ProcessInfo[]> {
    await latency();
    const device = this.findDevice(deviceId);
    if (!device.online) throw new ApiError('device_offline', `${device.name} is offline.`, 409);
    // A little jitter, so pull-to-refresh visibly updates the numbers.
    return copy(this.state.processes[deviceId] ?? []).map((process) => ({
      ...process,
      cpu_percent: round1(clamp(process.cpu_percent * randomBetween(0.7, 1.3), 0, 100)),
    }));
  }

  async getApps(deviceId: string): Promise<AppInfo[]> {
    await latency();
    const device = this.findDevice(deviceId);
    return device.kind === 'laptop' ? copy(this.state.apps) : [];
  }

  async getScenes(): Promise<SceneInfo[]> {
    await latency();
    return copy([...DEMO_SCENES]);
  }

  async createAction(deviceId: string, body: ActionRequest): Promise<ActionResult> {
    await latency();
    return copy(this.startAction(deviceId, body, 'You'));
  }

  private startAction(deviceId: string, request: ActionRequest, by: string): ActionResult {
    const device = this.findDevice(deviceId);
    if (!device.online) {
      throw new ApiError('device_offline', `${device.name} is offline right now.`, 409);
    }
    const actionId = this.nextId('act');
    const needsConfirmation = NEEDS_CONFIRMATION.includes(request.type);
    const label = describeAction(device, request, 'future');
    const action: MockAction = {
      deviceId,
      request,
      by,
      result: needsConfirmation
        ? { action_id: actionId, status: 'needs_confirmation', message: `${label}?` }
        : { action_id: actionId, status: 'running', message: `${label}…` },
    };
    this.actions.set(actionId, action);
    if (!needsConfirmation) this.runAction(action);
    return action.result;
  }

  async confirmAction(actionId: string): Promise<ActionResult> {
    await latency();
    const action = this.pendingAction(actionId);
    const device = this.findDevice(action.deviceId);
    action.result = {
      ...action.result,
      status: 'running',
      message: `${describeAction(device, action.request, 'future')}…`,
    };
    this.runAction(action);
    return copy(action.result);
  }

  async cancelAction(actionId: string): Promise<ActionResult> {
    await latency(200, 400);
    const action = this.pendingAction(actionId);
    const device = this.findDevice(action.deviceId);
    action.result = { ...action.result, status: 'failed', message: 'Cancelled. Nothing changed.' };
    // Nothing ran, so log what was asked for ("Close Chrome"), not "Closed…".
    const asked = describeAction(device, action.request, 'future').replace(
      ` on ${device.name}`,
      '',
    );
    this.addAudit(device, asked, 'cancelled', action.by);
    this.emit({ type: 'action_update', data: action.result });
    return copy(action.result);
  }

  private pendingAction(actionId: string): MockAction {
    const action = this.actions.get(actionId);
    if (!action) throw new ApiError('not_found', 'That action no longer exists.', 404);
    if (action.result.status !== 'needs_confirmation') {
      throw new ApiError('already_handled', 'This action was already handled.', 409);
    }
    return action;
  }

  private runAction(action: MockAction): void {
    setTimeout(() => {
      const device = this.findDevice(action.deviceId);
      const { request } = action;
      if (request.type === 'close_app') {
        const pid = request.params?.pid;
        const list = this.state.processes[action.deviceId] ?? [];
        this.state.processes[action.deviceId] = list.filter((process) => process.pid !== pid);
      } else if (request.type === 'open_app') {
        const appId = stringParam(request, 'app_id') ?? '';
        const processName =
          APP_PROCESS_NAMES[appId] ?? `${stringParam(request, 'name') ?? 'App'}.exe`;
        const list = this.state.processes[action.deviceId] ?? [];
        // Like Windows: opening an app that's already running just brings it to the front.
        if (!list.some((process) => process.name === processName)) {
          list.push({
            pid: 20_000 + this.sequence,
            name: processName,
            cpu_percent: 2.5,
            mem_mb: 240,
          });
        }
        this.state.processes[action.deviceId] = list;
      } else if (request.type === 'ring' && device.id === PHONE_ID) {
        this.emit({ type: 'command', data: { type: 'ring' } });
      } else if (request.type === 'shutdown') {
        device.online = false;
        device.cpu_percent = null;
        device.ram_percent = null;
        this.emit({ type: 'device_status', data: device });
        setTimeout(() => this.restart(device), RESTART_AFTER_SHUTDOWN_MS);
      }
      const label = describeAction(device, request, 'past');
      action.result = { ...action.result, status: 'done', message: `${label}.` };
      this.addAudit(device, label.replace(` on ${device.name}`, ''), 'done', action.by);
      this.emit({ type: 'action_update', data: action.result });
    }, ACTION_RUN_MS);
  }

  private restart(device: Device): void {
    device.online = true;
    device.cpu_percent = 18;
    device.ram_percent = 35;
    device.uptime_s = 0;
    device.last_seen = new Date().toISOString();
    this.emit({ type: 'device_status', data: device });
  }

  private addAudit(device: Device, action: string, status: AuditEntry['status'], by: string): void {
    this.state.audit.unshift({
      id: this.nextId('aud'),
      at: new Date().toISOString(),
      device_name: device.name,
      action,
      status,
      by,
    });
  }

  async getLocation(deviceId: string): Promise<Location> {
    await latency();
    const device = this.findDevice(deviceId);
    if (device.kind !== 'phone') {
      throw new ApiError('unsupported', 'Location is only shared by phones.', 400);
    }
    return copy(this.state.location);
  }

  async postPhoneStatus(body: PhoneStatusUpdate): Promise<void> {
    await latency(100, 250);
    const phone = this.findDevice(PHONE_ID);
    phone.battery = body.battery;
    phone.online = true;
    phone.last_seen = new Date().toISOString();
    if (body.location) {
      this.state.location = { ...body.location, updated_at: phone.last_seen };
    }
    this.emit({ type: 'device_status', data: phone });
  }

  // --- Assistant ---------------------------------------------------------------

  async sendMessage(text: string): Promise<AssistantReply> {
    await latency(700, 1_400);
    return this.answer(text);
  }

  async sendVoice(_audio: UploadFile): Promise<AssistantReply> {
    await latency(1_200, 2_000);
    // The demo hub can't really listen, so it "hears" one of these in turn.
    const transcript = VOICE_TRANSCRIPTS[this.voiceTurn % VOICE_TRANSCRIPTS.length];
    this.voiceTurn += 1;
    return { ...this.answer(transcript), transcript };
  }

  /** Keyword rules that imitate the hub's LLM + tool calls. */
  private answer(text: string): AssistantReply {
    const question = text.toLowerCase();
    const closeMatch = question.match(/\b(?:close|quit|kill)\s+([a-z0-9 ]+)/);

    if (closeMatch) {
      const wanted = closeMatch[1].replace(/\bon\b.*$/, '').trim();
      const target = (this.state.processes.legion ?? []).find((process) =>
        friendlyProcessName(process.name).toLowerCase().includes(wanted),
      );
      if (!target) {
        return {
          reply: `I couldn't find "${wanted}" running on Legion.`,
          tool_calls: [
            { tool: 'list_processes', args: { device: 'legion' }, result_summary: 'No match' },
          ],
        };
      }
      const pending = this.startAction(
        'legion',
        { type: 'close_app', params: { pid: target.pid, name: target.name } },
        'Assistant',
      );
      return {
        reply: `${friendlyProcessName(target.name)} is open on Legion. Confirm and I'll close it.`,
        tool_calls: [
          {
            tool: 'close_app',
            args: { device: 'legion', pid: target.pid },
            result_summary: 'Waiting for your confirmation',
          },
        ],
        pending_action: copy(pending),
      };
    }

    if (/battery|charg|legion|yoga|laptop|device|cpu/.test(question)) {
      const lines = this.state.devices.map((device) => {
        if (!device.online) return `${device.name} is offline`;
        const battery = device.battery
          ? `${device.battery.percent}%${device.battery.charging ? ' and charging' : ''}`
          : 'no battery info';
        const cpu = device.cpu_percent !== null ? `, CPU ${Math.round(device.cpu_percent)}%` : '';
        return `${device.name} is at ${battery}${cpu}`;
      });
      const online = this.state.devices.filter((device) => device.online).length;
      return {
        reply: `${lines.join('; ')}.`,
        tool_calls: [
          {
            tool: 'get_devices',
            args: {},
            result_summary: `${this.state.devices.length} devices, ${online} online`,
          },
        ],
      };
    }

    if (/eat|ate|food|meal|kcal|calorie|lunch|breakfast/.test(question)) {
      const meals = this.todaysItems().filter((item) => item.kind === 'meal');
      const processed = meals.map((item) => item.result).filter(isMealResult);
      const min = processed.reduce((sum, meal) => sum + meal.kcal_min, 0);
      const max = processed.reduce((sum, meal) => sum + meal.kcal_max, 0);
      const pending = meals.length - processed.length;
      const foods = processed.flatMap((meal) => meal.items.map((food) => food.name.toLowerCase()));
      return {
        reply:
          processed.length > 0
            ? `Today you had ${foods.join(', ')}: roughly ${min}–${max} kcal.${pending > 0 ? ` ${pending} photo is still being analysed.` : ''}`
            : 'No meals logged today yet. Snap a photo in Basket and I will estimate it.',
        tool_calls: [
          {
            tool: 'get_basket',
            args: { range: 'day', kind: 'meal' },
            result_summary: `${meals.length} meals, ${pending} pending`,
          },
        ],
      };
    }

    if (/spen|money|receipt|rupee|₹|cost|bought/.test(question)) {
      const weekStart = startOfWeek(new Date());
      const receipts = this.state.basket
        .filter((item) => new Date(item.created_at) >= weekStart)
        .map((item) => item.result)
        .filter(isReceiptResult);
      const total = receipts.reduce((sum, receipt) => sum + receipt.amount, 0);
      return {
        reply: `This week you spent ${formatINR(total)} across ${receipts.length} receipts${
          receipts.length > 0
            ? `, the biggest at ${receipts.reduce((a, b) => (a.amount > b.amount ? a : b)).merchant}`
            : ''
        }.`,
        tool_calls: [
          {
            tool: 'get_basket',
            args: { range: 'week', kind: 'receipt' },
            result_summary: `${receipts.length} receipts, ${formatINR(total)}`,
          },
        ],
      };
    }

    if (/routine|check-?in|habit|today/.test(question)) {
      const done = this.state.checkins.filter((checkin) => checkin.answer === 'yes').length;
      return {
        reply: `You've done ${done} of ${this.state.checkins.length} check-ins today. ${
          this.state.checkins.some((checkin) => checkin.answer === null)
            ? 'One is still open: I will remind you when it is due.'
            : 'All answered. Nice.'
        }`,
        tool_calls: [
          {
            tool: 'get_checkins',
            args: { date: toISODate(new Date()) },
            result_summary: `${done}/${this.state.checkins.length} done`,
          },
        ],
      };
    }

    return {
      reply:
        "I'm running in demo mode. Ask me about your devices, today's meals, this week's spending or your check-ins.",
      tool_calls: [],
    };
  }

  // --- Basket ------------------------------------------------------------------

  private todaysItems(): BasketItem[] {
    const now = new Date();
    return this.state.basket.filter((item) => isSameDay(new Date(item.created_at), now));
  }

  async getBasket({ date, range }: { date: string; range: BasketRange }): Promise<BasketItem[]> {
    await latency();
    const day = fromISODate(date);
    const start = range === 'day' ? startOfDay(day) : startOfWeek(day);
    const end = addDays(start, range === 'day' ? 1 : 7);
    return copy(
      this.state.basket
        .filter((item) => {
          const created = new Date(item.created_at);
          return created >= start && created < end;
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    );
  }

  async addBasketImage({
    kind,
    image,
  }: {
    kind: 'meal' | 'receipt';
    image: UploadFile;
  }): Promise<BasketItem> {
    await latency(500, 900);
    const item: BasketItem = {
      id: this.nextId('b'),
      kind,
      status: 'pending',
      created_at: new Date().toISOString(),
      image_url: image.uri,
    };
    this.state.basket.unshift(item);
    const result =
      kind === 'meal'
        ? pick(SAMPLE_MEALS)
        : { ...pick(SAMPLE_RECEIPTS), date: toISODate(new Date()) };
    this.processLater(item.id, UPLOAD_PROCESSING_MS, result);
    return copy(item);
  }

  async addBasketNote(text: string): Promise<BasketItem> {
    await latency();
    const trimmed = text.trim();
    if (!trimmed) throw new ApiError('validation_error', 'Write something first.', 422);
    const item: BasketItem = {
      id: this.nextId('b'),
      kind: 'note',
      status: 'processed',
      created_at: new Date().toISOString(),
      text: trimmed,
    };
    this.state.basket.unshift(item);
    return copy(item);
  }

  async addVoiceNote(_audio: UploadFile): Promise<BasketItem> {
    await latency(1_200, 2_000);
    return this.addBasketNote('Demo voice note: your hub would write down what you said here.');
  }

  async updateBasketItem(id: string, patch: BasketPatch): Promise<BasketItem> {
    await latency();
    const item = this.state.basket.find((entry) => entry.id === id);
    if (!item) throw new ApiError('not_found', 'That item no longer exists.', 404);
    if (patch.text !== undefined) item.text = patch.text;
    if (patch.result !== undefined) item.result = patch.result;
    return copy(item);
  }

  /**
   * Imitates semantic search: each query word also matches a few related
   * words (a stand-in for the hub's embeddings), then notes are ranked by overlap.
   */
  async searchNotes(query: string): Promise<NoteSearchHit[]> {
    await latency();
    const words = query
      .toLowerCase()
      .split(/\W+/)
      .filter((word) => word.length > 1)
      .map((word) => [word, ...(RELATED_WORDS[word] ?? [])]);
    if (words.length === 0) return [];
    return copy(
      this.state.basket
        .filter((item) => item.kind === 'note' && item.text)
        .map((item) => {
          const tokens = (item.text ?? '').toLowerCase().split(/\W+/);
          const hits = words.filter((group) =>
            group.some((word) => tokens.some((token) => token.startsWith(word))),
          );
          return { item, score: Math.round((hits.length / words.length) * 100) / 100 };
        })
        .filter((hit) => hit.score > 0)
        .sort((a, b) => b.score - a.score),
    );
  }

  // --- Life ----------------------------------------------------------------------

  async getRoutines(): Promise<Routine[]> {
    await latency();
    return copy([...this.state.routines].sort((a, b) => a.time.localeCompare(b.time)));
  }

  async createRoutine(input: RoutineInput): Promise<Routine> {
    await latency();
    const routine: Routine = { id: this.nextId('r'), ...validateRoutine(input) };
    this.state.routines.push(routine);
    this.ensureTodaysCheckin(routine);
    return copy(routine);
  }

  async updateRoutine(id: string, input: RoutineInput): Promise<Routine> {
    await latency();
    const index = this.state.routines.findIndex((routine) => routine.id === id);
    if (index === -1) throw new ApiError('not_found', 'That routine no longer exists.', 404);
    const routine: Routine = { id, ...validateRoutine(input) };
    this.state.routines[index] = routine;
    this.ensureTodaysCheckin(routine);
    return copy(routine);
  }

  /** Like the hub: a routine that asks for a check-in and runs today gets today's check-in. */
  private ensureTodaysCheckin(routine: Routine): void {
    const today = new Date();
    const runsToday = routine.days.includes(today.getDay());
    const exists = this.state.checkins.some((checkin) => checkin.routine_id === routine.id);
    if (routine.ask_checkin && runsToday && !exists) {
      this.state.checkins.push({
        id: this.nextId('c'),
        routine_id: routine.id,
        date: toISODate(today),
        answer: null,
      });
    }
    if ((!routine.ask_checkin || !runsToday) && exists) {
      this.state.checkins = this.state.checkins.filter(
        (checkin) => checkin.routine_id !== routine.id || checkin.answer !== null,
      );
    }
  }

  async deleteBasketItem(id: string): Promise<void> {
    await latency();
    if (!this.state.basket.some((item) => item.id === id)) {
      throw new ApiError('not_found', 'That item is not in the basket.', 404);
    }
    this.state.basket = this.state.basket.filter((item) => item.id !== id);
  }

  async deleteRoutine(id: string): Promise<void> {
    await latency();
    const before = this.state.routines.length;
    this.state.routines = this.state.routines.filter((routine) => routine.id !== id);
    if (this.state.routines.length === before) {
      throw new ApiError('not_found', 'That routine no longer exists.', 404);
    }
    this.state.checkins = this.state.checkins.filter((checkin) => checkin.routine_id !== id);
  }

  async getCheckins(date: string): Promise<CheckIn[]> {
    await latency();
    if (date !== toISODate(new Date())) return [];
    const timeOf = (checkin: CheckIn) =>
      this.state.routines.find((routine) => routine.id === checkin.routine_id)?.time ?? '99:99';
    return copy([...this.state.checkins].sort((a, b) => timeOf(a).localeCompare(timeOf(b))));
  }

  async answerCheckin(id: string, answer: 'yes' | 'no'): Promise<CheckIn> {
    await latency();
    const checkin = this.state.checkins.find((entry) => entry.id === id);
    if (!checkin) throw new ApiError('not_found', 'That check-in no longer exists.', 404);
    checkin.answer = answer;
    checkin.answered_at = new Date().toISOString();
    return copy(checkin);
  }

  async getPlaceEvents(date: string): Promise<PlaceEvent[]> {
    await latency();
    if (date !== toISODate(new Date())) return [];
    const at = (hour: number, minute: number) =>
      new Date(fromISODate(date).setHours(hour, minute)).toISOString();
    const day: PlaceEvent[] = [
      { place: 'home', event: 'left', at: at(8, 10) },
      { place: 'college', event: 'reached', at: at(8, 52) },
    ];
    return day.filter((event) => event.at <= new Date().toISOString());
  }

  // --- Reports & audit -------------------------------------------------------------

  async saveSleep(date: string, hours: number): Promise<void> {
    await latency();
    if (date === toISODate(new Date())) this.state.sleepLastNight = hours;
  }

  async processBasket(): Promise<number> {
    await latency();
    // The demo hub reads every photo by itself a few seconds after it arrives.
    return this.state.basket.filter((item) => item.status === 'pending').length;
  }

  private todayReport(): DailyReport {
    const items = this.todaysItems();
    const meals = items.map((item) => item.result).filter(isMealResult);
    const receipts = items.map((item) => item.result).filter(isReceiptResult);
    const day = {
      kcal_min: meals.reduce((sum, meal) => sum + meal.kcal_min, 0),
      kcal_max: meals.reduce((sum, meal) => sum + meal.kcal_max, 0),
      spent: receipts.reduce((sum, receipt) => sum + receipt.amount, 0),
      sleep_hours: this.state.sleepLastNight,
      checkins_done: this.state.checkins.filter((checkin) => checkin.answer === 'yes').length,
      checkins_total: this.state.checkins.length,
    };
    return { date: toISODate(new Date()), summary: summarizeDay(day), ...day };
  }

  async getDailyReport(date: string): Promise<DailyReport> {
    await latency();
    if (date === toISODate(new Date())) return this.todayReport();
    const past = this.state.pastDays.find((day) => day.date === date);
    if (!past) throw new ApiError('not_found', 'There is no report for that day yet.', 404);
    return copy(past);
  }

  async getWeeklyReport(weekStart: string): Promise<WeeklyReport> {
    await latency();
    const thisWeek = toISODate(startOfWeek(new Date()));
    let days: DailyReport[];
    if (weekStart === thisWeek) {
      days = [...this.state.pastDays, this.todayReport()];
    } else if (weekStart < thisWeek) {
      const random = seededRandom(weekStart);
      days = Array.from({ length: 7 }, (_, offset) => {
        const kcalMin = Math.round(1500 + random() * 600);
        const total = 3 + Math.floor(random() * 2);
        const day = {
          kcal_min: kcalMin,
          kcal_max: kcalMin + 250,
          spent: Math.round(random() * 1800),
          sleep_hours: round1(5.8 + random() * 2.6),
          checkins_done: Math.floor(random() * (total + 1)),
          checkins_total: total,
        };
        return {
          date: toISODate(addDays(fromISODate(weekStart), offset)),
          summary: summarizeDay(day),
          ...day,
        };
      });
    } else {
      throw new ApiError('not_found', 'That week has not happened yet.', 404);
    }
    const spent = days.reduce((sum, day) => sum + day.spent, 0);
    const done = days.reduce((sum, day) => sum + day.checkins_done, 0);
    const total = days.reduce((sum, day) => sum + day.checkins_total, 0);
    const avgKcal = Math.round(
      days.reduce((sum, day) => sum + (day.kcal_min + day.kcal_max) / 2, 0) /
        Math.max(1, days.length),
    );
    return copy({
      week_start: weekStart,
      summary: `About ${formatNumber(avgKcal)} kcal a day, ${formatINR(spent)} spent and ${done} of ${total} check-ins done.`,
      days,
      habits: this.state.routines
        .filter((routine) => routine.ask_checkin)
        .map(({ title, days: on }) => ({
          title,
          done: Math.max(0, on.length - 1),
          total: on.length,
        })),
    });
  }

  async getAuditLog({
    limit = 50,
    cursor,
  }: { limit?: number; cursor?: string | null } = {}): Promise<Page<AuditEntry>> {
    await latency();
    const sorted = [...this.state.audit].sort((a, b) => b.at.localeCompare(a.at));
    const start = cursor ? Number(cursor) || 0 : 0;
    const end = start + limit;
    return copy({
      items: sorted.slice(start, end),
      next_cursor: end < sorted.length ? String(end) : null,
    });
  }
}

let hub: MockHub | null = null;

/** The one shared mock hub (created on first use). */
export function getMockHub(): MockHub {
  hub ??= new MockHub();
  return hub;
}

export function createMockClient(): ApiClient {
  return getMockHub();
}

export type { MockHub };
