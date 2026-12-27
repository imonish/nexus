// The Nexus hub's REST API. Every request carries the app's token and device id in headers
// (never in the URL, which can end up in logs). Tested in __tests__/hubClient.test.ts.

import type {
  BasketPatch,
  DailyReport,
  PlaceEvent,
  Routine,
  RoutineInput,
  WeeklyReport,
} from '@/lib/api/types';

import type {
  ActionEntry,
  ActionRequest,
  ActionResponse,
  AssistantReply,
  Connection,
  DeviceSummary,
  HubBasketItem,
  HubCheckIn,
  HubNoteHit,
  HubScene,
  Me,
  PhoneReport,
  ProcessList,
} from './types';

export const DEVICE_HEADER = 'X-Nexus-Device';
const TIMEOUT_MS = 15_000; // the hub waits up to 10 s for an agent
const ASSISTANT_TIMEOUT_MS = 75_000; // the first question may wait while the hub loads its models
const PHOTO_TIMEOUT_MS = 60_000; // a few MB over mobile data
const VOICE_NOTE_TIMEOUT_MS = 180_000; // two minutes of speech take the hub a while
const SCENE_TIMEOUT_MS = 60_000; // several commands, one after the other

/** An error the hub answered with ({"detail": "..."}), or a network problem (status 0). */
export class HubError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HubError';
    // Keeps `instanceof HubError` working after Babel transpiles the class.
    Object.setPrototypeOf(this, HubError.prototype);
  }
}

export function authHeaders(connection: Connection): Record<string, string> {
  return {
    Authorization: `Bearer ${connection.token}`,
    [DEVICE_HEADER]: connection.deviceId,
  };
}

// A wrapper, not `fetch` itself: called as this.fetcher(...), the browser's fetch throws
// "Illegal invocation", because it must be called on window.
const callFetch: typeof fetch = (input, init) => fetch(input, init);

export type ProcessSort = 'cpu' | 'memory' | 'name';

/** A recording or photo: its bytes, and what kind of file it is, e.g. "audio/m4a". */
export type Upload = { bytes: Uint8Array<ArrayBuffer>; type: string };

type RequestOptions = { auth?: boolean; timeoutMs?: number };

export class HubClient {
  constructor(
    readonly connection: Connection,
    private readonly fetcher: typeof fetch = callFetch,
  ) {}

  /** Sends `body` as JSON, or an Upload as the file itself. */
  private async request<T>(
    method: string,
    path: string,
    body?: object | Upload,
    { auth = true, timeoutMs = TIMEOUT_MS }: RequestOptions = {},
  ): Promise<T> {
    const upload = body && 'bytes' in body ? (body as Upload) : null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await this.fetcher(this.connection.hubUrl + path, {
        method,
        headers: {
          ...(auth ? authHeaders(this.connection) : {}),
          ...(body ? { 'Content-Type': upload?.type ?? 'application/json' } : {}),
        },
        body: upload ? upload.bytes : body && JSON.stringify(body),
        signal: controller.signal,
      });
    } catch {
      throw new HubError(
        0,
        `Cannot reach the hub at ${this.connection.hubUrl}. Is it running, and is Tailscale on?`,
      );
    } finally {
      clearTimeout(timer);
    }
    const text = await response.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // not JSON (e.g. a proxy's error page): keep the status only
    }
    if (!response.ok) {
      const detail = (data as { detail?: unknown } | null)?.detail;
      throw new HubError(
        response.status,
        typeof detail === 'string' ? detail : `HTTP ${response.status}`,
      );
    }
    return data as T;
  }

  /** Is the hub up? Needs no token. */
  health(): Promise<{ status: string; service: string; version: string }> {
    return this.request('GET', '/health', undefined, { auth: false });
  }

  /** Swaps the one-time code from the laptop's QR code for this phone's own token. */
  join(code: string): Promise<{ device_id: string; kind: string; token: string }> {
    return this.request('POST', '/join', { code }, { auth: false });
  }

  /** Who the hub thinks this app is: a "phone" also reports itself (Day 6). */
  me(): Promise<Me> {
    return this.request('GET', '/me');
  }

  /** One report over HTTP: the background task's way, when no socket is open (NX-604). */
  postReport(report: PhoneReport): Promise<{ received_at: string }> {
    return this.request('POST', '/agent/report', report);
  }

  devices(): Promise<DeviceSummary[]> {
    return this.request('GET', '/devices');
  }

  processes(deviceId: string, sort: ProcessSort = 'cpu'): Promise<ProcessList> {
    return this.request(
      'GET',
      `/devices/${encodeURIComponent(deviceId)}/processes?sort=${sort}&limit=2000`,
    );
  }

  /** The scenes the owner set up on the hub, e.g. "home". */
  scenes(): Promise<HubScene[]> {
    return this.request('GET', '/scenes');
  }

  /** The audit log, newest first, without connections and questions. `before`: older than this. */
  actions(limit: number, before?: number): Promise<ActionEntry[]> {
    const older = before === undefined ? '' : `&before=${before}`;
    return this.request('GET', `/actions?brief=true&limit=${limit}${older}`);
  }

  /** Only kill_process waits for a yes (HTTP 202, needs_confirmation); the others run at once. */
  requestAction(deviceId: string, action: ActionRequest): Promise<ActionResponse> {
    const timeoutMs = action.action === 'run_scene' ? SCENE_TIMEOUT_MS : TIMEOUT_MS;
    const path = `/devices/${encodeURIComponent(deviceId)}/actions`;
    return this.request('POST', path, action, { timeoutMs });
  }

  /** Ask the brain something in words. */
  ask(text: string): Promise<AssistantReply> {
    return this.request(
      'POST',
      '/assistant/message',
      { text },
      { timeoutMs: ASSISTANT_TIMEOUT_MS },
    );
  }

  /** Ask with a recording. The answer has the transcript and a spoken reply. */
  askAloud(recording: Upload): Promise<AssistantReply> {
    return this.request('POST', '/assistant/voice', recording, { timeoutMs: ASSISTANT_TIMEOUT_MS });
  }

  /** What was added from `start` until just before `end`, newest first. */
  basket(start: Date, end: Date): Promise<HubBasketItem[]> {
    return this.request('GET', `/basket?start=${start.toISOString()}&end=${end.toISOString()}`);
  }

  addPhoto(kind: 'meal' | 'receipt', photo: Upload): Promise<HubBasketItem> {
    return this.request('POST', `/basket/photo?kind=${kind}`, photo, {
      timeoutMs: PHOTO_TIMEOUT_MS,
    });
  }

  addNote(text: string): Promise<HubBasketItem> {
    return this.request('POST', '/notes', { text });
  }

  addVoiceNote(recording: Upload): Promise<HubBasketItem> {
    return this.request('POST', '/notes/voice', recording, { timeoutMs: VOICE_NOTE_TIMEOUT_MS });
  }

  changeItem(id: string, patch: BasketPatch): Promise<HubBasketItem> {
    return this.request('PATCH', `/basket/${encodeURIComponent(id)}`, patch);
  }

  deleteItem(id: string): Promise<void> {
    return this.request('DELETE', `/basket/${encodeURIComponent(id)}`);
  }

  searchNotes(query: string): Promise<HubNoteHit[]> {
    return this.request('GET', `/notes/search?q=${encodeURIComponent(query)}`, undefined, {
      timeoutMs: ASSISTANT_TIMEOUT_MS, // the first search loads the embedding model
    });
  }

  routines(): Promise<Routine[]> {
    return this.request('GET', '/routines');
  }

  addRoutine(routine: RoutineInput): Promise<Routine> {
    return this.request('POST', '/routines', routine);
  }

  changeRoutine(id: string, routine: RoutineInput): Promise<Routine> {
    return this.request('PUT', `/routines/${encodeURIComponent(id)}`, routine);
  }

  deleteRoutine(id: string): Promise<void> {
    return this.request('DELETE', `/routines/${encodeURIComponent(id)}`);
  }

  /** `date` is this phone's own date, e.g. "2026-12-23". */
  checkins(date: string): Promise<HubCheckIn[]> {
    return this.request('GET', `/checkins?date=${date}`);
  }

  answerCheckin(id: string, answer: 'yes' | 'no'): Promise<HubCheckIn> {
    return this.request('POST', `/checkins/${encodeURIComponent(id)}`, { answer });
  }

  addPlaceEvent({ place, event, at }: PlaceEvent): Promise<void> {
    return this.request('POST', '/places/events', { place, event, at });
  }

  placeEvents(start: Date, end: Date): Promise<PlaceEvent[]> {
    const span = `start=${start.toISOString()}&end=${end.toISOString()}`;
    return this.request('GET', `/places/events?${span}`);
  }

  saveSleep(date: string, hours: number): Promise<void> {
    return this.request('PUT', `/sleep/${date}`, { hours });
  }

  /** Read the waiting photos now; the results arrive on /ws/live. */
  processBasket(): Promise<{ waiting: number }> {
    return this.request('POST', '/basket/process');
  }

  /** The brain writes the sentence, so a new report can take a few seconds. */
  dailyReport(date: string): Promise<DailyReport> {
    return this.request('GET', `/reports/daily?date=${date}`, undefined, {
      timeoutMs: ASSISTANT_TIMEOUT_MS,
    });
  }

  weeklyReport(weekStart: string): Promise<WeeklyReport> {
    return this.request('GET', `/reports/weekly?week_start=${weekStart}`, undefined, {
      timeoutMs: ASSISTANT_TIMEOUT_MS,
    });
  }

  confirm(actionId: string): Promise<ActionResponse> {
    return this.request('POST', `/actions/${encodeURIComponent(actionId)}/confirm`);
  }

  cancel(actionId: string): Promise<ActionResponse> {
    return this.request('POST', `/actions/${encodeURIComponent(actionId)}/cancel`);
  }
}
