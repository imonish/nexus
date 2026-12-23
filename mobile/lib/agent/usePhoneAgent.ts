import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { queryKeys } from '@/lib/api/queryKeys';
import { useAppInForeground } from '@/lib/hooks/useAppInForeground';
import { HubClient } from '@/lib/hub/client';
import { resumePlaces } from '@/lib/places/geofence';
import { getToken, selectApiMode, useSession } from '@/lib/store/session';

import { useLocationSharing } from './locationSharing';
import { startPhoneAgent } from './phoneAgent';
import { enableBackgroundReports } from './reportTask';

/** Refresh the screens at most this often because of our own reports. */
const REFRESH_MS = 30_000;

/**
 * The phone agent, mounted once next to the live connection. Only when this app was paired as
 * a "phone" on the real hub (pair_device.py phone --kind phone): then, while Nexus is open, it
 * keeps /ws/agent open (battery, place, ring), and it asks Android for the background report
 * every ~15 minutes while Nexus is closed (NX-604). In demo mode it does nothing.
 */
export function usePhoneAgent(): void {
  const queryClient = useQueryClient();
  const foreground = useAppInForeground();
  const sharing = useLocationSharing((state) => state.enabled);
  const mode = useSession(selectApiMode);
  const hubUrl = useSession((state) => state.hubUrl);
  const deviceId = useSession((state) => state.deviceId);
  const lastRefresh = useRef(0);

  useEffect(() => {
    void useLocationSharing.getState().refresh();
    void resumePlaces().catch(() => {});
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web' || mode !== 'real' || !hubUrl || !deviceId || !foreground) return;
    let stop: (() => void) | null = null;
    let cancelled = false;

    void (async () => {
      const token = await getToken();
      if (!token || cancelled) return;
      const connection = { hubUrl, deviceId, token };
      try {
        // Only a "phone" reports itself; an "app" device is just a remote control.
        if ((await new HubClient(connection).me()).kind !== 'phone' || cancelled) return;
      } catch {
        return; // hub not reachable: the next time the app comes to the front tries again
      }
      void enableBackgroundReports().catch(() => {});
      stop = startPhoneAgent(connection, {
        shareLocation: sharing,
        onReport: () => {
          if (Date.now() - lastRefresh.current < REFRESH_MS) return;
          lastRefresh.current = Date.now();
          void queryClient.invalidateQueries({ queryKey: queryKeys.devices() });
        },
      });
    })();

    return () => {
      cancelled = true;
      stop?.();
    };
  }, [mode, hubUrl, deviceId, foreground, sharing, queryClient]);
}
