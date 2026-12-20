// NX-501: keep the device list live.
//
// On the phone: one WebSocket to /ws/live. The hub sends a snapshot, then every change the
// moment it happens. If the connection drops, try again after 1 s, 2 s, 4 s ... up to 30 s.
// In a browser (the web preview) a WebSocket cannot send our sign-in headers, so it asks
// GET /devices every 5 s instead.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { authHeaders, HubClient, HubError } from './api';
import { applyLiveMessage, liveUrl } from './logic';
import type { DeviceSummary, LiveMessage } from './types';

export type LiveMode = 'connecting' | 'live' | 'polling' | 'offline';

const POLL_MS = 5_000;
const MAX_RETRY_MS = 30_000;

// React Native's WebSocket takes headers as a third argument; browsers' does not.
type NativeWebSocket = new (
  url: string,
  protocols: string[] | null,
  options: { headers: Record<string, string> },
) => WebSocket;

export function useLiveDevices(client: HubClient) {
  const [devices, setDevices] = useState<DeviceSummary[]>([]);
  const [mode, setMode] = useState<LiveMode>('connecting');
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const fresh = await client.devices();
      if (!alive.current) return;
      setDevices(fresh);
      setError(null);
      if (Platform.OS === 'web') setMode('polling');
    } catch (e) {
      if (!alive.current) return;
      setError(e instanceof HubError ? e.message : String(e));
      if (Platform.OS === 'web') setMode('offline');
    }
  }, [client]);

  useEffect(() => {
    alive.current = true;
    if (Platform.OS === 'web') {
      refresh();
      const timer = setInterval(refresh, POLL_MS);
      return () => {
        alive.current = false;
        clearInterval(timer);
      };
    }

    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let delay = 1_000;

    const connect = () => {
      setMode('connecting');
      const Socket = WebSocket as unknown as NativeWebSocket;
      socket = new Socket(liveUrl(client.connection.hubUrl), null, {
        headers: authHeaders(client.connection),
      });
      socket.onopen = () => {
        delay = 1_000;
        setMode('live');
        setError(null);
      };
      socket.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as LiveMessage;
        setDevices((current) => applyLiveMessage(current, message));
      };
      socket.onclose = () => {
        if (!alive.current) return;
        setMode('offline');
        setError('Lost the live connection; trying again');
        retry = setTimeout(connect, delay);
        delay = Math.min(delay * 2, MAX_RETRY_MS);
      };
    };
    connect();
    return () => {
      alive.current = false;
      if (retry) clearTimeout(retry);
      socket?.close();
    };
  }, [client, refresh]);

  return { devices, mode, error, refresh };
}
