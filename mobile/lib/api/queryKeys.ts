import type { BasketRange } from './types';

/**
 * Every TanStack Query cache key in one place. Keys are arrays, so
 * invalidating `['basket']` also refreshes `['basket', 'day', '2026-12-20']`.
 */
export const queryKeys = {
  devices: () => ['devices'] as const,
  scenes: () => ['scenes'] as const,
  processes: (deviceId: string) => ['devices', deviceId, 'processes'] as const,
  apps: (deviceId: string) => ['devices', deviceId, 'apps'] as const,
  location: (deviceId: string) => ['devices', deviceId, 'location'] as const,
  allBasket: () => ['basket'] as const,
  basket: (range: BasketRange, date: string) => ['basket', range, date] as const,
  noteSearch: (query: string) => ['notes', 'search', query] as const,
  routines: () => ['routines'] as const,
  allCheckins: () => ['checkins'] as const,
  checkins: (date: string) => ['checkins', date] as const,
  allPlaces: () => ['places'] as const,
  places: (date: string) => ['places', date] as const,
  allReports: () => ['reports'] as const,
  dailyReport: (date: string) => ['reports', 'daily', date] as const,
  weeklyReport: (weekStart: string) => ['reports', 'weekly', weekStart] as const,
  allAuditLogs: () => ['audit-log'] as const,
  auditLog: (limit: number) => ['audit-log', limit] as const,
};
