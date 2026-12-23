import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef } from 'react';

import { useToast, type ToastApi } from '@/components/ui';
import { queryKeys } from '@/lib/api/queryKeys';
import type { BasketItem, Device, WsServerEvent } from '@/lib/api/types';
import { startRinging } from '@/lib/agent/ring';
import { settleAction, useConnection } from '@/lib/store/realtime';

import { useApi } from './useApi';
import { useAppInForeground } from './useAppInForeground';

/**
 * Keeps the live connection open while the app is on screen and writes each
 * event straight into the TanStack Query cache, so every screen updates
 * without asking the hub again. Mounted once, in the tabs layout.
 */
export function useRealtime(): void {
  const api = useApi();
  const queryClient = useQueryClient();
  const toast = useToast();
  const foreground = useAppInForeground();
  const connectedBefore = useRef(false);

  const onEvent = useEffectEvent((event: WsServerEvent) => {
    applyEvent(queryClient, toast, event);
  });

  const onConnected = useEffectEvent(() => {
    // Events sent while we were away are lost, so catch up once by refetching.
    if (connectedBefore.current) void queryClient.invalidateQueries();
    connectedBefore.current = true;
  });

  useEffect(() => {
    if (!foreground) return;
    const { setStatus } = useConnection.getState();
    const unsubscribe = api.subscribe({
      onEvent,
      onStatus: (status) => {
        if (status === 'connected') onConnected();
        setStatus(status);
      },
    });
    return () => {
      unsubscribe();
      setStatus('connecting');
    };
  }, [api, foreground]);
}

function applyEvent(queryClient: QueryClient, toast: ToastApi, event: WsServerEvent): void {
  switch (event.type) {
    case 'device_status': {
      const device = event.data;
      queryClient.setQueryData<Device[]>(queryKeys.devices(), (devices) => {
        if (!devices) return devices;
        const known = devices.some((entry) => entry.id === device.id);
        return known
          ? devices.map((entry) => (entry.id === device.id ? device : entry))
          : [...devices, device];
      });
      return;
    }

    case 'device_removed': {
      const { id } = event.data;
      queryClient.setQueryData<Device[]>(queryKeys.devices(), (devices) =>
        devices?.filter((entry) => entry.id !== id),
      );
      return;
    }

    case 'basket_gone':
      void queryClient.invalidateQueries({ queryKey: queryKeys.allBasket() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allReports() });
      void queryClient.invalidateQueries({ queryKey: ['notes'] });
      return;

    case 'basket_update': {
      const item = event.data;
      let found = false;
      queryClient.setQueriesData<BasketItem[]>({ queryKey: queryKeys.allBasket() }, (items) => {
        if (!items?.some((entry) => entry.id === item.id)) return items;
        found = true;
        return items.map((entry) => (entry.id === item.id ? item : entry));
      });
      if (item.kind === 'note') void queryClient.invalidateQueries({ queryKey: ['notes'] });
      // A new item (e.g. added from another phone): let the lists refetch.
      if (!found) void queryClient.invalidateQueries({ queryKey: queryKeys.allBasket() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allReports() });
      return;
    }

    case 'action_update': {
      const action = event.data;
      if (action.status !== 'done' && action.status !== 'failed') return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.allAuditLogs() });
      // Closing or opening an app changes that laptop's process list.
      void queryClient.invalidateQueries({ queryKey: queryKeys.devices() });
      if (settleAction(action)) {
        toast.show({
          tone: action.status === 'done' ? 'success' : 'error',
          message: action.message,
        });
      }
      return;
    }

    case 'life_update':
      void queryClient.invalidateQueries({ queryKey: queryKeys.routines() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allCheckins() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allPlaces() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allReports() });
      return;

    case 'checkin_due':
      void queryClient.invalidateQueries({ queryKey: queryKeys.allCheckins() });
      return;

    case 'command':
      // Someone pressed Ring in Find my phone: play the alarm on this phone.
      if (event.data.type === 'ring') startRinging();
      return;
  }
}
