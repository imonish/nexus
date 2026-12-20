// The hub's JSON, as TypeScript types. They mirror hub/protocol.py and hub/schemas.py:
// when a field changes there, change it here too.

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

export interface DeviceSummary {
  device_id: string;
  kind: DeviceKind;
  online: boolean;
  created_at: string | null;
  last_seen: string | null;
  status: StatusReport | null;
}

export interface ProcessList {
  device_id: string;
  process_count: number;
  processes: ProcessInfo[];
}

export type ActionRequest =
  | { action: 'kill_process'; pid: number; name: string }
  | { action: 'open_app'; app: string };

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

// Messages on the live WebSocket /ws/live.
export type LiveMessage =
  | { type: 'snapshot'; devices: DeviceSummary[] }
  | { type: 'status'; device_id: string; received_at: string; status: StatusReport }
  | { type: 'presence'; device_id: string; online: boolean; at: string }
  | { type: 'device_added'; device: DeviceSummary }
  | { type: 'device_removed'; device_id: string }
  | ({ type: 'action'; by: string } & ActionResponse);

// What the app needs to reach the hub. The token comes from
//   scripts\pair_device.py phone-app --kind app   (on the Legion).
export interface Connection {
  hubUrl: string; // e.g. http://legion:8000 (the Legion's Tailscale name)
  deviceId: string; // e.g. phone-app
  token: string;
}
