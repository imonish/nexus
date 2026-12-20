// The Android phone agent (Day 6): while the app is open, the phone is a device like the
// laptops. It keeps /ws/agent open, like agents/windows does:
//   - NX-601  a PhoneReport every minute, and at once when the charger goes in or out;
//   - NX-602  the place, from a location watch (only if the owner turned on location sharing);
//   - NX-603  answers the hub's "ring" command: loud alarm + vibration (lib/agent/ring.ts).
// If the connection drops it tries again after 1 s, 2 s, 4 s ... up to 30 s.
// Plain functions, no React: usePhoneAgent starts and stops it.

import * as Battery from 'expo-battery';
import * as Location from 'expo-location';

import { authHeaders } from '@/lib/hub/client';
import { agentUrl, planCommand } from '@/lib/hub/logic';
import type { Connection, HubCommand, PhoneLocation } from '@/lib/hub/types';

import { readPhoneStatus, toPhoneLocation } from './phoneStatus';
import { startRinging } from './ring';

const REPORT_MS = 60_000;
const MAX_RETRY_MS = 30_000;

// React Native's WebSocket takes headers as a third argument.
type NativeWebSocket = new (
  url: string,
  protocols: string[] | null,
  options: { headers: Record<string, string> },
) => WebSocket;

export type AgentOptions = {
  /** Share the place too. Only true once the owner allowed "while using the app" location. */
  shareLocation: boolean;
  /** Something changed on the phone (a report went out): screens can refresh. */
  onReport?: () => void;
};

/** Starts the agent; returns a function that stops it. */
export function startPhoneAgent(connection: Connection, options: AgentOptions): () => void {
  let alive = true;
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let delay = 1_000;
  let watch: Location.LocationSubscription | null = null;
  let location: PhoneLocation | null = null;

  const send = async () => {
    if (socket?.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(JSON.stringify(await readPhoneStatus(location)));
      options.onReport?.();
    } catch {
      // a sensor hiccup: the next report tries again
    }
  };

  const onCommand = (raw: string) => {
    let command: HubCommand;
    try {
      command = JSON.parse(raw) as HubCommand;
    } catch {
      return;
    }
    if (command.type !== 'command') return;
    const { ringSeconds, result } = planCommand(command);
    if (ringSeconds !== null) startRinging(ringSeconds);
    socket?.send(JSON.stringify(result));
  };

  const connect = () => {
    if (!alive) return;
    const Socket = WebSocket as unknown as NativeWebSocket;
    const ws = new Socket(agentUrl(connection.hubUrl), null, { headers: authHeaders(connection) });
    socket = ws;
    ws.onopen = () => {
      delay = 1_000;
      void send();
    };
    ws.onmessage = (event) => onCommand(String(event.data));
    ws.onerror = () => {}; // always followed by onclose
    ws.onclose = () => {
      if (!alive) return;
      retry = setTimeout(connect, delay);
      delay = Math.min(delay * 2, MAX_RETRY_MS);
    };
  };

  if (options.shareLocation) {
    // A gentle watch: every minute or 25 m moved, no high-power GPS. Never asks for permission.
    Location.getForegroundPermissionsAsync()
      .then(async (permission) => {
        if (!alive || !permission.granted) return;
        const subscription = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: REPORT_MS, distanceInterval: 25 },
          (position) => {
            const first = location === null;
            location = toPhoneLocation(position);
            if (first) void send(); // show the place on the map straight away
          },
        );
        if (alive) watch = subscription;
        else subscription.remove();
      })
      .catch(() => {});
  }

  let charger: { remove: () => void } | null = null;
  try {
    charger = Battery.addBatteryStateListener(() => void send());
  } catch {
    // no battery events on this platform
  }
  const timer = setInterval(() => void send(), REPORT_MS);
  connect();

  return () => {
    alive = false;
    clearInterval(timer);
    charger?.remove();
    watch?.remove();
    if (retry) clearTimeout(retry);
    socket?.close();
  };
}
