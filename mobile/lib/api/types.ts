/**
 * Shapes shared with the Nexus hub (FastAPI). The first block is the agreed
 * contract, copied exactly from the brief. The second block covers request and
 * response bodies the brief names but does not spell out: they are this app's
 * best guess and are listed in README.md so the hub can match them.
 */

// ---------------------------------------------------------------------------
// Contract from the brief
// ---------------------------------------------------------------------------

export type DeviceKind = 'laptop' | 'phone';

export interface Device {
  id: string;
  name: string;
  kind: DeviceKind;
  online: boolean;
  battery: { percent: number; charging: boolean } | null;
  cpu_percent: number | null;
  ram_percent: number | null;
  uptime_s: number | null;
  last_seen: string;
}

export interface ProcessInfo {
  pid: number;
  name: string;
  cpu_percent: number;
  mem_mb: number;
}

export type ActionType = 'close_app' | 'open_app' | 'ring' | 'lock' | 'shutdown' | 'scene';

export type ActionStatus = 'needs_confirmation' | 'queued' | 'running' | 'done' | 'failed';

export interface ActionResult {
  action_id: string;
  status: ActionStatus;
  message: string;
}

export interface Location {
  lat: number;
  lng: number;
  accuracy_m: number;
  updated_at: string;
}

export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
  result_summary: string;
}

export interface AssistantReply {
  transcript?: string;
  reply: string;
  tool_calls: ToolCall[];
  pending_action?: ActionResult;
  audio_url?: string;
}

export type BasketKind = 'meal' | 'receipt' | 'note';

export type BasketStatus = 'pending' | 'processed' | 'failed';

export interface MealResult {
  items: { name: string; portion: string }[];
  kcal_min: number;
  kcal_max: number;
}

export interface ReceiptResult {
  amount: number;
  currency: 'INR';
  merchant: string;
  date: string;
  category: string;
}

export interface BasketItem {
  id: string;
  kind: BasketKind;
  status: BasketStatus;
  created_at: string;
  image_url?: string;
  text?: string;
  result?: MealResult | ReceiptResult;
}

export interface Routine {
  id: string;
  title: string;
  /** "HH:mm", 24-hour. */
  time: string;
  /** 0 = Sunday … 6 = Saturday. */
  days: number[];
  ask_checkin: boolean;
}

export interface CheckIn {
  id: string;
  routine_id: string;
  date: string;
  answer: 'yes' | 'no' | null;
  answered_at?: string;
}

export type PlaceName = 'home' | 'college';

/** The phone left or reached a place (NX-1204). */
export interface PlaceEvent {
  place: PlaceName;
  event: 'left' | 'reached';
  at: string;
}

export interface DailyReport {
  date: string;
  summary: string;
  kcal_min: number;
  kcal_max: number;
  spent: number;
  sleep_hours: number | null;
  checkins_done: number;
  checkins_total: number;
}

/** One routine over a week, e.g. Gym 3 of 4. */
export interface Habit {
  title: string;
  done: number;
  total: number;
}

export interface WeeklyReport {
  week_start: string;
  summary: string;
  days: DailyReport[];
  habits: Habit[];
}

/** How something in the activity log ended. */
export type AuditStatus = ActionStatus | 'cancelled' | 'refused' | 'expired';

export interface AuditEntry {
  id: string;
  at: string;
  /** Null when it was not about one device (music) or the title names it (pairing). */
  device_name: string | null;
  action: string;
  status: AuditStatus;
  by: string | null;
  /** More, where the title is not enough: why it failed, or what a scene did. */
  note?: string;
}

// ---------------------------------------------------------------------------
// Assumed shapes (named in the brief, not spelled out)
// ---------------------------------------------------------------------------

/** Every error the hub sends: `{"error": {"code", "message"}}`. */
export interface ApiErrorBody {
  error: { code: string; message: string };
}

/** GET /health */
export interface HealthResponse {
  status: string;
  version?: string;
}

/** POST /pair */
export interface PairRequest {
  code: string;
  device_name: string;
}

export interface PairResponse {
  token: string;
  device_id: string;
}

/** GET /devices/{id}/apps */
export interface AppInfo {
  id: string;
  name: string;
}

/** GET /scenes: one-tap presets, set up on the hub. */
export interface SceneInfo {
  id: string;
  /** What it does, e.g. ["Open vscode", "Play music"]. */
  steps: string[];
}

/** POST /devices/{id}/actions */
export interface ActionRequest {
  type: ActionType;
  /** e.g. `{ pid, name }` for close_app, `{ app_id }` for open_app, `{ scene }` for scene. */
  params?: Record<string, unknown>;
}

/** POST /devices/me/status, sent by the phone agent in the background. */
export interface PhoneStatusUpdate {
  battery: { percent: number; charging: boolean } | null;
  location?: Omit<Location, 'updated_at'>;
}

/** GET /basket?date=YYYY-MM-DD&range=day|week */
export type BasketRange = 'day' | 'week';

/** PATCH /basket/{id} */
export interface BasketPatch {
  text?: string;
  result?: MealResult | ReceiptResult;
}

/** GET /notes/search?q= */
export interface NoteSearchHit {
  item: BasketItem;
  /** 0–1, higher is closer. */
  score: number;
}

/** POST /routines and PUT /routines/{id} */
export type RoutineInput = Omit<Routine, 'id'>;

/** GET /audit-log?limit=50&cursor= */
export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

/** A local file to upload (photo or voice clip). */
export interface UploadFile {
  uri: string;
  name: string;
  /** MIME type, e.g. "image/jpeg" or "audio/m4a". */
  type: string;
}

// ---------------------------------------------------------------------------
// WebSocket messages: ws(s)://<hub>/api/v1/ws?token=…
// Assumed envelope: { "type": <name>, "data": <payload> }.
// ---------------------------------------------------------------------------

export type WsServerEvent =
  | { type: 'device_status'; data: Device }
  | { type: 'device_removed'; data: { id: string } }
  | { type: 'action_update'; data: ActionResult }
  | { type: 'basket_update'; data: BasketItem }
  | { type: 'basket_gone'; data: { id: string } }
  | { type: 'life_update' }
  | { type: 'checkin_due'; data: CheckIn }
  | { type: 'command'; data: { type: 'ring' } };

export type WsClientEvent = { type: 'ping' };

export function isMealResult(result: BasketItem['result']): result is MealResult {
  return !!result && 'kcal_min' in result;
}

export function isReceiptResult(result: BasketItem['result']): result is ReceiptResult {
  return !!result && 'amount' in result;
}
