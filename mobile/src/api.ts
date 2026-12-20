// The hub's REST API. Every request carries the app's token and device id in headers
// (never in the URL, which can end up in logs).

import type {
  ActionRequest,
  ActionResponse,
  Connection,
  DeviceSummary,
  Me,
  PhoneReport,
  ProcessList,
} from './types';
import type { SortKey } from './logic';

export const DEVICE_HEADER = 'X-Nexus-Device';
const TIMEOUT_MS = 15_000; // the hub waits up to 10 s for an agent

/** An error the hub answered with ({"detail": "..."}), or a network problem (status 0). */
export class HubError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HubError';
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

export class HubClient {
  constructor(
    readonly connection: Connection,
    private readonly fetcher: typeof fetch = callFetch,
  ) {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response: Response;
    try {
      response = await this.fetcher(this.connection.hubUrl + path, {
        method,
        headers: {
          ...authHeaders(this.connection),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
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
    const data = text ? JSON.parse(text) : null;
    if (!response.ok) {
      const detail = typeof data?.detail === 'string' ? data.detail : `HTTP ${response.status}`;
      throw new HubError(response.status, detail);
    }
    return data as T;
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

  processes(deviceId: string, sort: SortKey): Promise<ProcessList> {
    return this.request('GET', `/devices/${encodeURIComponent(deviceId)}/processes?sort=${sort}&limit=2000`);
  }

  /** open_app runs at once; kill_process answers needs_confirmation (HTTP 202). */
  requestAction(deviceId: string, action: ActionRequest): Promise<ActionResponse> {
    return this.request('POST', `/devices/${encodeURIComponent(deviceId)}/actions`, action);
  }

  confirm(actionId: string): Promise<ActionResponse> {
    return this.request('POST', `/actions/${encodeURIComponent(actionId)}/confirm`);
  }

  cancel(actionId: string): Promise<ActionResponse> {
    return this.request('POST', `/actions/${encodeURIComponent(actionId)}/cancel`);
  }
}
