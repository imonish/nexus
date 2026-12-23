import type { WsClientEvent, WsServerEvent } from './types';

export type RealtimeStatus = 'connecting' | 'connected' | 'reconnecting';

export type RealtimeHandlers = {
  onEvent: (event: WsServerEvent) => void;
  onStatus: (status: RealtimeStatus) => void;
};

/** Closes a live connection for good. */
export type Unsubscribe = () => void;

const PING_INTERVAL_MS = 25_000;
const MAX_BACKOFF_MS = 30_000;
const SERVER_EVENTS: ReadonlySet<string> = new Set([
  'device_status',
  'device_removed',
  'action_update',
  'basket_update',
  'basket_gone',
  'checkin_due',
  'command',
]);

/** Wait before reconnect attempt n (from 0): 1 s, 2 s, 4 s, 8 s, 16 s, then 30 s each time. */
export function backoffDelay(attempt: number): number {
  return Math.min(MAX_BACKOFF_MS, 1_000 * 2 ** attempt);
}

/** Accepts only well-formed `{ "type", "data" }` messages with a type the app knows. */
export function parseServerEvent(raw: unknown): WsServerEvent | null {
  if (typeof raw !== 'string') return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value === 'object' && value !== null && 'type' in value && 'data' in value) {
      const { type } = value as { type: unknown };
      if (typeof type === 'string' && SERVER_EVENTS.has(type)) return value as WsServerEvent;
    }
  } catch {
    // Not JSON: ignore the message.
  }
  return null;
}

/**
 * Keeps one WebSocket to the hub open.
 * - Sends `{"type":"ping"}` every 25 s, so idle connections aren't dropped.
 * - After any drop, reconnects with exponential backoff (1, 2, 4… up to 30 s),
 *   so a hub that is down isn't flooded with retries. A successful connection
 *   resets the backoff.
 * `getUrl` runs before every attempt, so a new token is always picked up.
 */
export function connectHubSocket(
  getUrl: () => Promise<string | null>,
  handlers: RealtimeHandlers,
): Unsubscribe {
  let socket: WebSocket | null = null;
  let attempt = 0;
  let stopped = false;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const stopPing = () => {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = null;
  };

  const retryLater = () => {
    if (stopped) return;
    handlers.onStatus('reconnecting');
    retryTimer = setTimeout(() => void open(), backoffDelay(attempt));
    attempt += 1;
  };

  async function open(): Promise<void> {
    retryTimer = null;
    if (stopped) return;
    const url = await getUrl();
    if (stopped) return;
    if (!url) {
      retryLater();
      return;
    }

    const ws = new WebSocket(url);
    socket = ws;
    ws.onopen = () => {
      attempt = 0;
      handlers.onStatus('connected');
      const ping: WsClientEvent = { type: 'ping' };
      pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(ping));
      }, PING_INTERVAL_MS);
    };
    ws.onmessage = (message) => {
      const event = parseServerEvent(message.data);
      if (event) handlers.onEvent(event);
    };
    // An error is always followed by `onclose`, which schedules the retry.
    ws.onerror = () => {};
    ws.onclose = () => {
      stopPing();
      if (socket === ws) socket = null;
      retryLater();
    };
  }

  handlers.onStatus('connecting');
  void open();

  return () => {
    stopped = true;
    stopPing();
    if (retryTimer) clearTimeout(retryTimer);
    const ws = socket;
    socket = null;
    ws?.close();
  };
}
