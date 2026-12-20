import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import { useToast } from '@/components/ui';
import { toUserMessage } from '@/lib/api/errors';
import type { ActionRequest, ActionResult } from '@/lib/api/types';
import { errorHaptic } from '@/lib/haptics';
import { useApi } from '@/lib/hooks/useApi';

import { ConfirmActionSheet, type PendingAction } from './ConfirmActionSheet';
import { followAction, type ActionCallbacks } from './followAction';

export type { ActionOutcome } from './followAction';

export type RunActionOptions = ActionCallbacks & {
  /** Text of the confirm button, e.g. "Run Focus". */
  confirmLabel?: string;
  /** Red confirm button, for actions that can lose work (close an app, shut down). */
  destructive?: boolean;
};

type ActionFlow = {
  /**
   * Asks the hub to do something on a device. Safe actions just run (with a
   * toast); risky ones open the confirm sheet, which asks for the PIN.
   * Resolves once the hub has answered, so buttons can show a spinner until
   * then. Use `onStarted` / `onSettled` to follow the action after that.
   */
  run: (deviceId: string, request: ActionRequest, options?: RunActionOptions) => Promise<void>;
  /**
   * Finishes an action the hub already proposed (the assistant's "Confirm"):
   * opens the sheet straight at the PIN, then confirms it with the hub.
   */
  confirmProposed: (action: ActionResult, options?: RunActionOptions) => void;
};

const ActionFlowContext = createContext<ActionFlow | null>(null);

/** One shared flow for every screen that controls a device (Home, device detail, Assistant). */
export function ActionFlowProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const toast = useToast();
  const [pending, setPending] = useState<PendingAction | null>(null);
  // Separate from `pending`, so the sheet keeps its content while it slides away.
  const [sheetOpen, setSheetOpen] = useState(false);

  const run = useCallback<ActionFlow['run']>(
    async (deviceId, request, options = {}) => {
      const { confirmLabel = 'Confirm', destructive = false, onStarted, onSettled } = options;
      try {
        const result = await api.createAction(deviceId, request);
        if (result.status === 'needs_confirmation') {
          setPending({
            actionId: result.action_id,
            message: result.message,
            confirmLabel,
            destructive,
            callbacks: { onStarted, onSettled },
          });
          setSheetOpen(true);
          return;
        }
        followAction(result, toast, { onStarted, onSettled });
      } catch (error) {
        errorHaptic();
        toast.show({ tone: 'error', message: toUserMessage(error) });
        onSettled?.('failed');
      }
    },
    [api, toast],
  );

  const confirmProposed = useCallback<ActionFlow['confirmProposed']>((action, options = {}) => {
    const { confirmLabel = 'Confirm', destructive = false, onStarted, onSettled } = options;
    setPending({
      actionId: action.action_id,
      message: action.message,
      confirmLabel,
      destructive,
      callbacks: { onStarted, onSettled },
      startAtPin: true,
    });
    setSheetOpen(true);
  }, []);

  const flow = useMemo(() => ({ run, confirmProposed }), [run, confirmProposed]);

  return (
    <ActionFlowContext.Provider value={flow}>
      {children}
      <ConfirmActionSheet
        action={pending}
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
      />
    </ActionFlowContext.Provider>
  );
}

export function useActionFlow(): ActionFlow {
  const flow = useContext(ActionFlowContext);
  if (!flow) throw new Error('useActionFlow must be used inside <ActionFlowProvider>.');
  return flow;
}
