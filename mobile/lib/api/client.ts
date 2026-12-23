import { createMockClient } from './mock';
import { createRealClient } from './real';
import type {
  ActionRequest,
  ActionResult,
  AppInfo,
  AssistantReply,
  AuditEntry,
  BasketItem,
  BasketPatch,
  BasketRange,
  CheckIn,
  DailyReport,
  Device,
  HealthResponse,
  Location,
  NoteSearchHit,
  PlaceEvent,
  Page,
  PairRequest,
  PairResponse,
  PhoneStatusUpdate,
  ProcessInfo,
  Routine,
  RoutineInput,
  SceneInfo,
  UploadFile,
  WeeklyReport,
} from './types';
import type { RealtimeHandlers, Unsubscribe } from './ws';

export type ApiMode = 'mock' | 'real';

/**
 * Everything the app can ask the hub. The real client (HTTP) and the mock
 * client (in-memory demo data) both implement this, so screens never know
 * which one they are talking to. Switching is a single setting.
 */
export interface ApiClient {
  readonly mode: ApiMode;

  health(): Promise<HealthResponse>;
  pair(body: PairRequest): Promise<PairResponse>;

  getDevices(): Promise<Device[]>;
  getProcesses(deviceId: string): Promise<ProcessInfo[]>;
  getApps(deviceId: string): Promise<AppInfo[]>;
  getScenes(): Promise<SceneInfo[]>;
  createAction(deviceId: string, body: ActionRequest): Promise<ActionResult>;
  confirmAction(actionId: string): Promise<ActionResult>;
  cancelAction(actionId: string): Promise<ActionResult>;
  getLocation(deviceId: string): Promise<Location>;
  postPhoneStatus(body: PhoneStatusUpdate): Promise<void>;

  sendMessage(text: string): Promise<AssistantReply>;
  sendVoice(audio: UploadFile): Promise<AssistantReply>;

  getBasket(query: { date: string; range: BasketRange }): Promise<BasketItem[]>;
  addBasketImage(input: { kind: 'meal' | 'receipt'; image: UploadFile }): Promise<BasketItem>;
  addBasketNote(text: string): Promise<BasketItem>;
  /** A spoken note: the hub writes it down. */
  addVoiceNote(audio: UploadFile): Promise<BasketItem>;
  updateBasketItem(id: string, patch: BasketPatch): Promise<BasketItem>;
  /** For good: also the photo's file. */
  deleteBasketItem(id: string): Promise<void>;
  searchNotes(query: string): Promise<NoteSearchHit[]>;

  getRoutines(): Promise<Routine[]>;
  createRoutine(input: RoutineInput): Promise<Routine>;
  updateRoutine(id: string, input: RoutineInput): Promise<Routine>;
  deleteRoutine(id: string): Promise<void>;
  getCheckins(date: string): Promise<CheckIn[]>;
  answerCheckin(id: string, answer: 'yes' | 'no'): Promise<CheckIn>;
  /** When this phone left or reached home and college on that day, oldest first. */
  getPlaceEvents(date: string): Promise<PlaceEvent[]>;

  /** How long the owner slept in the night before that day. */
  saveSleep(date: string, hours: number): Promise<void>;
  /** Read the waiting photos now instead of tonight. Resolves with how many there are. */
  processBasket(): Promise<number>;

  getDailyReport(date: string): Promise<DailyReport>;
  getWeeklyReport(weekStart: string): Promise<WeeklyReport>;
  getAuditLog(params?: { limit?: number; cursor?: string | null }): Promise<Page<AuditEntry>>;

  /**
   * Live updates: a WebSocket in the real client, timers in the mock.
   * Returns a function that disconnects.
   */
  subscribe(handlers: RealtimeHandlers): Unsubscribe;
}

export type ClientSettings = {
  mode: ApiMode;
  hubUrl: string | null;
  /** The id this app was paired under on the hub (sent in the X-Nexus-Device header). */
  deviceId: string | null;
  getToken: () => Promise<string | null>;
};

const realClients = new Map<string, ApiClient>();

/**
 * Returns the client for the current settings. The mock client is a single
 * shared instance, so its demo state survives re-renders and screen changes.
 */
export function getApiClient({ mode, hubUrl, deviceId, getToken }: ClientSettings): ApiClient {
  if (mode === 'mock') return createMockClient();
  const key = `${hubUrl ?? ''}|${deviceId ?? ''}`;
  let client = realClients.get(key);
  if (!client) {
    client = createRealClient({ hubUrl, deviceId, getToken });
    realClients.set(key, client);
  }
  return client;
}
