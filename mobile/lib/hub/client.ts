// The Nexus hub's REST API. Every request carries the app's token and device id in headers
// (never in the URL, which can end up in logs). Tested in __tests__/hubClient.test.ts.

import type {
  ActionRequest,
  ActionResponse,
  Connection,
  DeviceSummary,
  Me,
  PhoneReport,
  ProcessList,
} from './types';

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

export class HubClient {
  constructor(
    readonly connection: Connection,
    private readonly fetcher: typeof fetch = callFetch,
  ) {}

  private async request<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response: Response;
    try {
      response = await this.fetcher(this.connection.hubUrl + path, {
        method,
        headers: {
          ...(auth ? authHeaders(this.connection) : {}),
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
    return this.request('GET', '/health', undefined, false);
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

  /** open_app and ring_phone run at once; kill_process answers needs_confirmation (HTTP 202). */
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
