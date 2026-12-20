import type { ToastApi } from '@/components/ui';
import type { ActionResult } from '@/lib/api/types';
import { errorHaptic, successHaptic } from '@/lib/haptics';
import { waitForAction, watchAction } from '@/lib/store/realtime';

/** How an action ended. `unknown`: no result arrived in time (e.g. the connection dropped). */
export type ActionOutcome = 'done' | 'failed' | 'cancelled' | 'unknown';

/** Optional hooks for the screen that started an action. */
export type ActionCallbacks = {
  /** The action is really under way: right away for safe actions, after the PIN for risky ones. */
  onStarted?: () => void;
  /** Called once, with how it ended (including the user cancelling). */
  onSettled?: (outcome: ActionOutcome) => void;
};

/**
 * Tells the user what the hub answered (toast + haptic) and keeps the screen
 * that started the action informed. If the action is still going, the app
 * waits for its final `action_update` event, which shows a second toast.
 */
export function followAction(
  result: ActionResult,
  toast: ToastApi,
  { onStarted, onSettled }: ActionCallbacks = {},
): void {
  switch (result.status) {
    case 'queued':
    case 'running':
      watchAction(result.action_id);
      toast.show({ tone: 'info', message: result.message });
      onStarted?.();
      void waitForAction(result.action_id).then((final) => {
        if (!final) onSettled?.('unknown');
        else onSettled?.(final.status === 'done' ? 'done' : 'failed');
      });
      return;
    case 'done':
      successHaptic();
      toast.show({ tone: 'success', message: result.message });
      onStarted?.();
      onSettled?.('done');
      return;
    case 'failed':
      errorHaptic();
      toast.show({ tone: 'error', message: result.message });
      onSettled?.('failed');
      return;
    case 'needs_confirmation':
      // The caller opens the confirm sheet instead.
      return;
  }
}
