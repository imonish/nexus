// The Android phone agent (Day 6): while the app is open, the phone is a device like the
// laptops. It keeps /ws/agent open, like agents/windows does:
//   - NX-601  a PhoneReport every minute, and at once when the charger goes in or out;
//   - NX-602  the place, from a location watch (only if the owner allows location);
//   - NX-603  answers the hub's "ring" command: loud alarm + vibration.
// If the connection drops it tries again after 1 s, 2 s, 4 s ... up to 30 s.

import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';

import { authHeaders } from './api';
import { agentUrl, planCommand } from './logic';
import { allowLocation, readPhoneStatus, toPhoneLocation } from './phoneStatus';
import { startRinging, stopRinging } from './ringer';
import type { Connection, HubCommand, PhoneLocation } from './types';

export type AgentState = 'connecting' | 'connected' | 'offline';

const REPORT_MS = 60_000;
const MAX_RETRY_MS = 30_000;

// React Native's WebSocket takes headers as a third argument.
type NativeWebSocket = new (
  url: string,
  protocols: string[] | null,
  options: { headers: Record<string, string> },
) => WebSocket;

export function usePhoneAgent(connection: Connection, enabled: boolean) {
  const [state, setState] = useState<AgentState>('connecting');
  const [locationAllowed, setLocationAllowed] = useState<boolean | null>(null);
  const [ringing, setRinging] = useState(false);
  const location = useRef<PhoneLocation | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let delay = 1_000;
    let watch: Location.LocationSubscription | null = null;

    const send = async () => {
      if (socket?.readyState !== WebSocket.OPEN) return;
      try {
        socket.send(JSON.stringify(await readPhoneStatus(location.current)));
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
      if (ringSeconds !== null) {
        setRinging(true);
        startRinging(ringSeconds, () => setRinging(false)).catch(() => setRinging(false));
      }
      socket?.send(JSON.stringify(result));
    };

    const connect = () => {
      setState('connecting');
      const Socket = WebSocket as unknown as NativeWebSocket;
      socket = new Socket(agentUrl(connection.hubUrl), null, { headers: authHeaders(connection) });
      socket.onopen = () => {
        delay = 1_000;
        setState('connected');
        send();
      };
      socket.onmessage = (event) => onCommand(String(event.data));
      socket.onclose = () => {
        if (!alive) return;
        setState('offline');
        retry = setTimeout(connect, delay);
        delay = Math.min(delay * 2, MAX_RETRY_MS);
      };
    };

    // Location: ask once; then a gentle watch (every minute or 25 m moved, no high-power GPS).
    allowLocation()
      .then(async (allowed) => {
        if (!alive) return;
        setLocationAllowed(allowed);
        if (!allowed) return;
        watch = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: REPORT_MS, distanceInterval: 25 },
          (position) => {
            const first = location.current === null;
            location.current = toPhoneLocation(position);
            if (first) send(); // show the place on the map straight away
          },
        );
        if (!alive) watch.remove();
      })
      .catch(() => alive && setLocationAllowed(false));

    const charger = Battery.addBatteryStateListener(() => send());
    const timer = setInterval(send, REPORT_MS);
    connect();

    return () => {
      alive = false;
      clearInterval(timer);
      charger.remove();
      watch?.remove();
      if (retry) clearTimeout(retry);
      socket?.close();
      stopRinging();
    };
  }, [connection, enabled]);

  return { state, locationAllowed, ringing, stopRinging };
}
