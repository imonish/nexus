import { create } from 'zustand';

import type { ActionResult } from '@/lib/api/types';
import type { RealtimeStatus } from '@/lib/api/ws';

type ConnectionState = {
  status: RealtimeStatus;
  setStatus: (status: RealtimeStatus) => void;
};

/** State of the live connection to the hub, for the "Live / Reconnecting…" pill. */
export const useConnection = create<ConnectionState>()((set) => ({
  status: 'connecting',
  setStatus: (status) => set({ status }),
}));

/** After this long without a final result, stop waiting (the event was probably lost). */
const ACTION_WAIT_MS = 60_000;

type Waiter = (result: ActionResult | null) => void;

/**
 * Actions this app started and is waiting on, each with the screens that want
 * its final result. Only these get a toast when they finish, so jobs started
 * elsewhere (the hub's own schedule, another phone) don't pop up out of
 * nowhere. This doesn't affect rendering, so it isn't React state.
 */
const watchedActions = new Map<string, Set<Waiter>>();

export function watchAction(actionId: string): void {
  if (!watchedActions.has(actionId)) watchedActions.set(actionId, new Set());
}

/**
 * Resolves with the action's final result (`done` or `failed`), or `null` if
 * the app isn't watching it or nothing arrives within a minute.
 */
export function waitForAction(
  actionId: string,
  timeoutMs = ACTION_WAIT_MS,
): Promise<ActionResult | null> {
  const waiters = watchedActions.get(actionId);
  if (!waiters) return Promise.resolve(null);
  return new Promise((resolve) => {
    const finish: Waiter = (result) => {
      clearTimeout(timer);
      waiters.delete(finish);
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    waiters.add(finish);
  });
}

/**
 * Called by the live connection when an action finishes. Hands the result to
 * everyone waiting and returns true if the app was watching this action.
 */
export function settleAction(result: ActionResult): boolean {
  const waiters = watchedActions.get(result.action_id);
  if (!waiters) return false;
  watchedActions.delete(result.action_id);
  for (const waiter of waiters) waiter(result);
  return true;
}
