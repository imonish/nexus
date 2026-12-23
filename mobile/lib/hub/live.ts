// Live updates from the Nexus hub, as the events the screens understand (lib/api/ws.ts).
//
// On the phone: one WebSocket to /ws/live, signed in with headers. The hub sends a snapshot,
// then every change the moment it happens. If the connection drops, try again after 1 s, 2 s,
// 4 s ... up to 30 s. In a browser a WebSocket cannot send headers, so it asks GET /devices
// every 5 s instead.

import { Platform } from 'react-native';

import type { WsServerEvent } from '@/lib/api/types';
import { backoffDelay, type RealtimeHandlers, type Unsubscribe } from '@/lib/api/ws';

import { toActionResult, toBasketItem, toDevice } from './adapter';
import { authHeaders, type HubClient } from './client';
import { applyLiveMessage, liveUrl } from './logic';
import type { DeviceSummary, LiveMessage } from './types';

const POLL_MS = 5_000;

// React Native's WebSocket takes headers as a third argument; browsers' does not.
type NativeWebSocket = new (
  url: string,
  protocols: string[] | null,
  options: { headers: Record<string, string> },
) => WebSocket;

/**
 * Turns one hub message into screen events. `before` is the device list before the message,
 * so a removed device can be reported too. Pure, tested in __tests__/hubAdapter.test.ts.
 */
export function eventsFor(before: DeviceSummary[], message: LiveMessage): WsServerEvent[] {
  if (message.type === 'action') {
    return [{ type: 'action_update', data: toActionResult(message) }];
  }
  if (message.type === 'basket') {
    return [{ type: 'basket_update', data: toBasketItem(message.item) }];
  }
  if (message.type === 'basket_gone') return [{ type: 'basket_gone', data: { id: message.id } }];
  if (message.type === 'life') return [{ type: 'life_update' }];
  const after = applyLiveMessage(before, message);
  const events: WsServerEvent[] = [];
  for (const summary of after) {
    const old = before.find((d) => d.device_id === summary.device_id);
    if (old === summary) continue; // unchanged
    const device = toDevice(summary);
    if (device) events.push({ type: 'device_status', data: device });
  }
  for (const old of before) {
    if (!after.some((d) => d.device_id === old.device_id)) {
      events.push({ type: 'device_removed', data: { id: old.device_id } });
    }
  }
  return events;
}

export function subscribeToHub(client: HubClient, handlers: RealtimeHandlers): Unsubscribe {
  let devices: DeviceSummary[] = [];
  let stopped = false;

  const apply = (message: LiveMessage) => {
    const events = eventsFor(devices, message);
    if (!['action', 'basket', 'basket_gone', 'life'].includes(message.type)) {
      devices = applyLiveMessage(devices, message);
    }
    events.forEach(handlers.onEvent);
  };

  if (Platform.OS === 'web') {
    const poll = async () => {
      try {
        apply({ type: 'snapshot', devices: await client.devices() });
        handlers.onStatus('connected');
      } catch {
        handlers.onStatus('reconnecting');
      }
    };
    handlers.onStatus('connecting');
    void poll();
    const timer = setInterval(() => void poll(), POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }

  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const connect = () => {
    if (stopped) return;
    const Socket = WebSocket as unknown as NativeWebSocket;
    const ws = new Socket(liveUrl(client.connection.hubUrl), null, {
      headers: authHeaders(client.connection),
    });
    socket = ws;
    ws.onopen = () => {
      attempt = 0;
      handlers.onStatus('connected');
    };
    ws.onmessage = (event) => {
      try {
        apply(JSON.parse(String(event.data)) as LiveMessage);
      } catch {
        // not a message we know: ignore it
      }
    };
    ws.onerror = () => {}; // always followed by onclose
    ws.onclose = () => {
      if (stopped) return;
      if (socket === ws) socket = null;
      handlers.onStatus('reconnecting');
      retry = setTimeout(connect, backoffDelay(attempt));
      attempt += 1;
    };
  };

  handlers.onStatus('connecting');
  connect();
  return () => {
    stopped = true;
    if (retry) clearTimeout(retry);
    socket?.close();
  };
}
