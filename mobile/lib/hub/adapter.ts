// Translates between the Nexus hub's JSON (lib/hub/types.ts, a mirror of hub/schemas.py) and
// the shapes the screens use (lib/api/types.ts). Pure functions, tested in
// __tests__/hubAdapter.test.ts. Keeping the translation here means the screens never change
// when the hub's wire format does.

import type {
  ActionRequest,
  ActionResult,
  ActionType,
  AppInfo,
  AssistantReply,
  BasketItem,
  CheckIn,
  Device,
  Location,
  ProcessInfo,
  RoutineInput,
} from '@/lib/api/types';

import { isPhoneReport, laptopReport } from './logic';
import type {
  ActionRequest as HubActionRequest,
  ActionResponse,
  AssistantReply as HubAssistantReply,
  DeviceSummary,
  HubBasketItem,
  HubCheckIn,
  ProcessInfo as HubProcessInfo,
} from './types';

/** How long Ring plays on the phone: the alarm screen says "about a minute". */
export const RING_SECONDS = 60;

/** Laptops and phones become cards. "app" devices (a browser, this app) are clients, not machines. */
export function toDevice(summary: DeviceSummary): Device | null {
  if (summary.kind === 'app') return null;
  const laptop = laptopReport(summary);
  const phone = isPhoneReport(summary.status) ? summary.status : null;

  let battery: Device['battery'] = null;
  if (laptop?.system.battery) {
    battery = {
      percent: Math.round(laptop.system.battery.percent),
      charging: laptop.system.battery.plugged_in,
    };
  } else if (phone?.battery) {
    battery = {
      percent: Math.round(phone.battery.percent),
      charging: phone.battery.state === 'charging' || phone.battery.state === 'full',
    };
  }

  return {
    id: summary.device_id,
    name: summary.device_id,
    kind: summary.kind,
    online: summary.online,
    battery,
    cpu_percent: laptop ? laptop.system.cpu_percent : null,
    ram_percent: laptop ? laptop.system.ram_percent : null,
    uptime_s: laptop ? laptop.system.uptime_seconds : null,
    last_seen: summary.last_seen ?? summary.created_at ?? new Date(0).toISOString(),
  };
}

export function toDevices(summaries: DeviceSummary[]): Device[] {
  return summaries
    .map(toDevice)
    .filter((device): device is Device => device !== null)
    .sort((a, b) => Number(b.online) - Number(a.online) || a.id.localeCompare(b.id));
}

/** Where a phone last said it was. Null if it never shared a place. */
export function toLocation(summary: DeviceSummary): Location | null {
  if (!isPhoneReport(summary.status) || !summary.status.location) return null;
  const where = summary.status.location;
  return {
    lat: where.latitude,
    lng: where.longitude,
    accuracy_m: Math.max(1, Math.round(where.accuracy_m ?? 50)),
    updated_at: where.located_at,
  };
}

export function toProcess(process: HubProcessInfo): ProcessInfo {
  return {
    pid: process.pid,
    name: process.name,
    cpu_percent: process.cpu_percent,
    mem_mb: process.memory_mb,
  };
}

/** The apps a laptop allows Nexus to start (AGENT_APPS on the laptop), from its last report. */
export function toApps(summary: DeviceSummary): AppInfo[] {
  return (laptopReport(summary)?.apps ?? []).map((name) => ({ id: name, name }));
}

/** The actions our hub can do today. Lock and shut down come later. */
const SUPPORTED: ReadonlySet<ActionType> = new Set(['close_app', 'open_app', 'ring', 'scene']);

const LATER: Record<string, string> = {
  lock: 'Locking a laptop',
  shutdown: 'Shutting down a laptop',
};

export function isSupportedAction(request: ActionRequest): boolean {
  return SUPPORTED.has(request.type);
}

/** "Locking a laptop isn't in Nexus yet. It comes in a later version." */
export function unsupportedMessage(request: ActionRequest): string {
  return `${LATER[request.type] ?? 'This action'} isn't in Nexus yet. It comes in a later version.`;
}

function text(params: Record<string, unknown> | undefined, key: string): string | null {
  const value = params?.[key];
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** The screens' request -> the hub's request body. Null if the hub can't do it. */
export function toHubAction(request: ActionRequest): HubActionRequest | null {
  switch (request.type) {
    case 'close_app': {
      const pid = request.params?.pid;
      const name = text(request.params, 'name');
      return typeof pid === 'number' && name ? { action: 'kill_process', pid, name } : null;
    }
    case 'open_app': {
      const app = text(request.params, 'app_id');
      return app ? { action: 'open_app', app } : null;
    }
    case 'ring':
      return { action: 'ring_phone', seconds: RING_SECONDS };
    case 'scene': {
      const scene = text(request.params, 'scene');
      return scene ? { action: 'run_scene', scene } : null;
    }
    default:
      return null;
  }
}

/**
 * The hub's answer -> the screens' result. A cancelled action reads as failed, with its reason.
 * While the hub waits for a yes, the message is the question itself ("Close chrome.exe (PID 42)
 * on legion?"): the hub's own message then only says how long it waits, and the confirm sheet
 * must always name what it is about to do.
 */
export function toActionResult(response: ActionResponse): ActionResult {
  const status: ActionResult['status'] =
    response.state === 'needs_confirmation'
      ? 'needs_confirmation'
      : response.state === 'done'
        ? 'done'
        : 'failed';
  return {
    action_id: response.action_id,
    status,
    message:
      status === 'needs_confirmation'
        ? `${response.summary}?`
        : response.message || response.summary,
  };
}

/** A basket item. The hub writes null for "none"; the screens leave it out. */
export function toBasketItem(item: HubBasketItem): BasketItem {
  return {
    id: item.id,
    kind: item.kind,
    status: item.status,
    created_at: item.created_at,
    text: item.text ?? undefined,
    image_url: item.image_url ?? undefined,
    result: item.result ?? undefined,
  };
}

export function toCheckIn(checkin: HubCheckIn): CheckIn {
  return { ...checkin, answered_at: checkin.answered_at ?? undefined };
}

/** What the hub needs for a routine, and nothing else: it refuses fields it does not know. */
export function toRoutineInput({ title, time, days, ask_checkin }: RoutineInput): RoutineInput {
  return { title, time, days, ask_checkin };
}

/** The brain's answer -> a chat message. The hub writes null for "none"; the chat leaves it out. */
export function toAssistantReply(answer: HubAssistantReply): AssistantReply {
  return {
    reply: answer.reply,
    tool_calls: answer.tool_calls,
    transcript: answer.transcript ?? undefined,
    audio_url: answer.audio_url ?? undefined,
    pending_action: answer.pending_action ? toActionResult(answer.pending_action) : undefined,
  };
}
