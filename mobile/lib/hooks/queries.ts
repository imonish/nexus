import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { queryKeys } from '@/lib/api/queryKeys';
import type { BasketRange } from '@/lib/api/types';

import { useApi } from './useApi';

/**
 * Read hooks for each screen. Each returns TanStack Query's result
 * (`data`, `isPending`, `error`, `refetch`…), which drives the loading,
 * empty and error states.
 */

/** How often an open task manager asks the laptop for its running apps. */
const PROCESS_REFRESH_MS = 10_000;

export function useDevices() {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.devices(), queryFn: () => api.getDevices() });
}

/** The hub's scenes. They change only when its .env does, so they count as fresh for 5 min. */
export function useScenes() {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.scenes(),
    queryFn: () => api.getScenes(),
    staleTime: 5 * 60_000,
  });
}

/**
 * One device, picked out of the shared device list. Using the same cache as
 * Home means live `device_status` events update this screen too.
 * `null` means the hub doesn't know this device (any more).
 */
export function useDevice(deviceId: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.devices(),
    queryFn: () => api.getDevices(),
    select: (devices) => devices.find((device) => device.id === deviceId) ?? null,
  });
}

/**
 * A laptop's running apps. The hub doesn't push these over the WebSocket,
 * so the list refreshes every 10 s while the task manager is open.
 */
export function useProcesses(deviceId: string, enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.processes(deviceId),
    queryFn: () => api.getProcesses(deviceId),
    enabled,
    refetchInterval: PROCESS_REFRESH_MS,
  });
}

/** Where a phone was last seen. Polled every 30 s while Find my phone is open. */
export const LOCATION_REFRESH_MS = 30_000;

export function useLocation(deviceId: string | undefined, enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.location(deviceId ?? 'none'),
    queryFn: () => api.getLocation(deviceId ?? ''),
    enabled: enabled && Boolean(deviceId),
    refetchInterval: LOCATION_REFRESH_MS,
  });
}

/** Apps the hub can start on a laptop. They rarely change, so they count as fresh for 5 min. */
export function useApps(deviceId: string, enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.apps(deviceId),
    queryFn: () => api.getApps(deviceId),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useBasket(range: BasketRange, date: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.basket(range, date),
    queryFn: () => api.getBasket({ date, range }),
  });
}

export function useRoutines() {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.routines(), queryFn: () => api.getRoutines() });
}

export function useCheckins(date: string) {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.checkins(date), queryFn: () => api.getCheckins(date) });
}

/** When this phone left or reached home and college on that day. */
export function usePlaceEvents(date: string) {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.places(date), queryFn: () => api.getPlaceEvents(date) });
}

export function useDailyReport(date: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.dailyReport(date),
    queryFn: () => api.getDailyReport(date),
  });
}

export function useAuditLog(limit = 50) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.auditLog(limit),
    queryFn: () => api.getAuditLog({ limit }),
  });
}

/** Search notes by meaning. Only runs for 2+ characters; results stay fresh for a minute. */
export function useNoteSearch(query: string) {
  const api = useApi();
  const trimmed = query.trim();
  return useQuery({
    queryKey: queryKeys.noteSearch(trimmed),
    queryFn: () => api.searchNotes(trimmed),
    enabled: trimmed.length >= 2,
    staleTime: 60_000,
  });
}

export function useWeeklyReport(weekStart: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.weeklyReport(weekStart),
    queryFn: () => api.getWeeklyReport(weekStart),
  });
}

/** The whole activity log, 30 entries a page; `fetchNextPage` loads older ones. */
export function useAuditLogPages(pageSize = 30) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [...queryKeys.allAuditLogs(), 'pages', pageSize],
    queryFn: ({ pageParam }) => api.getAuditLog({ limit: pageSize, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  });
}
