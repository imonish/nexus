// The hub's JSON, as TypeScript types. They mirror hub/devices/protocol.py and hub/schemas.py:
// when a field changes there, change it here too.

import type { BasketKind, BasketStatus, MealResult, ReceiptResult } from '@/lib/api/types';

export type DeviceKind = 'laptop' | 'phone' | 'app';

export interface Battery {
  percent: number;
  plugged_in: boolean;
  minutes_left: number | null;
}

export interface SystemStatus {
  hostname: string;
  cpu_percent: number;
  cpu_count: number;
  ram_total_mb: number;
  ram_used_mb: number;
  ram_percent: number;
  disk_total_gb: number;
  disk_used_gb: number;
  disk_percent: number;
  uptime_seconds: number;
  battery: Battery | null;
}

export interface ProcessInfo {
  pid: number;
  name: string;
  cpu_percent: number;
  memory_mb: number;
}

export interface StatusReport {
  type: 'status';
  collected_at: string;
  system: SystemStatus;
  process_count: number;
  top_processes: ProcessInfo[];
  apps?: string[];
}

// Day 6: what the Nexus app on an Android phone sends about the phone itself.
export type PhoneBatteryState = 'charging' | 'full' | 'not_charging' | 'unplugged' | 'unknown';

export interface PhoneBattery {
  percent: number;
  state: PhoneBatteryState;
  low_power_mode: boolean;
}

export interface PhoneLocation {
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  located_at: string;
}

export interface PhoneReport {
  type: 'phone_status';
  collected_at: string;
  model: string;
  os_version: string;
  battery: PhoneBattery | null;
  location: PhoneLocation | null;
  background: boolean;
}

/** A device's latest report: a laptop's StatusReport or a phone's PhoneReport. */
export type DeviceReport = StatusReport | PhoneReport;

export interface DeviceSummary {
  device_id: string;
  kind: DeviceKind;
  online: boolean;
  created_at: string | null;
  last_seen: string | null;
  status: DeviceReport | null;
}

export interface Me {
  name: string;
  kind: 'owner' | DeviceKind;
}

export interface ProcessList {
  device_id: string;
  process_count: number;
  processes: ProcessInfo[];
}

export type ActionRequest =
  | { action: 'kill_process'; pid: number; name: string }
  | { action: 'open_app'; app: string }
  | { action: 'ring_phone'; seconds: number }
  | { action: 'run_scene'; scene: string };

/** GET /scenes (Day 9): a scene set in the hub's .env, and what it does, step by step. */
export interface HubScene {
  scene: string;
  steps: string[];
}

/** GET /actions: one line of the audit log. The newest has the highest id. */
export interface ActionEntry {
  id: number;
  at: string;
  actor: string;
  action: string;
  device_id: string | null;
  result: string;
  detail: string;
}

export type ActionState = 'needs_confirmation' | 'done' | 'failed' | 'cancelled';

export interface ActionResponse {
  action_id: string;
  device_id: string;
  action: string;
  summary: string;
  state: ActionState;
  message: string;
  expires_at: string | null;
}

// The assistant (Day 7 and 8): POST /assistant/message and /assistant/voice.
export interface AssistantReply {
  reply: string;
  tool_calls: { tool: string; args: Record<string, unknown>; result_summary: string }[];
  pending_action: ActionResponse | null;
  transcript: string | null;
  audio_url: string | null;
  timings_ms: Record<string, number>;
}

// The basket (Day 11): GET /basket, POST /basket/photo, /notes and /notes/voice.
export interface HubBasketItem {
  id: string;
  kind: BasketKind;
  status: BasketStatus;
  created_at: string;
  text: string | null;
  image_url: string | null;
  result: MealResult | ReceiptResult | null;
}

/** GET /notes/search */
export interface HubNoteHit {
  item: HubBasketItem;
  score: number;
}

/** GET /checkins. Routines and place events look the same on the hub and on the screens. */
export interface HubCheckIn {
  id: string;
  routine_id: string;
  date: string;
  answer: 'yes' | 'no' | null;
  answered_at: string | null;
}

// Messages on the live WebSocket /ws/live.
export type LiveMessage =
  | { type: 'snapshot'; devices: DeviceSummary[] }
  | { type: 'status'; device_id: string; received_at: string; status: DeviceReport }
  | { type: 'presence'; device_id: string; online: boolean; at: string }
  | { type: 'device_added'; device: DeviceSummary }
  | { type: 'device_removed'; device_id: string }
  | { type: 'basket'; item: HubBasketItem }
  | { type: 'basket_gone'; id: string }
  | { type: 'life' }
  | ({ type: 'action'; by: string } & ActionResponse);

// What the app needs to reach the hub. The token comes from (on the Legion)
//   scripts\devices\pair_device.py phone --kind phone   on the Android phone (Day 6), or
//   scripts\devices\pair_device.py browser --kind app   for the app in a browser.
export interface Connection {
  hubUrl: string; // e.g. http://legion:8000 (the Legion's Tailscale name)
  deviceId: string; // e.g. phone
  token: string;
}

// Commands the hub sends down the phone's /ws/agent socket, and the phone's answer.
export interface HubCommand {
  type: 'command';
  id: string;
  action: string;
  seconds?: number;
}

export interface CommandResult {
  type: 'result';
  id: string;
  ok: boolean;
  message: string;
}
