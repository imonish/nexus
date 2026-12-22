import { ShieldCheck } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, BottomSheet, GlassButton, PinPad, useToast } from '@/components/ui';
import { colors, spacing } from '@/constants/theme';
import { toUserMessage } from '@/lib/api/errors';
import { errorHaptic, tapHaptic } from '@/lib/haptics';
import { useApi } from '@/lib/hooks/useApi';
import { PIN_LENGTH, pinLockRemainingMs, verifyPin } from '@/lib/security/pin';
import { formatWait } from '@/lib/format';

import { followAction, type ActionCallbacks } from './followAction';

/** An action the hub is holding until the user confirms it. */
export type PendingAction = {
  actionId: string;
  /** The hub's question, e.g. "Close Chrome on Legion?" */
  message: string;
  confirmLabel: string;
  /** Red button for actions that can lose work, like closing an app. */
  destructive: boolean;
  /** The starting screen's hooks, called as the action moves on. */
  callbacks: ActionCallbacks;
  /** Skip the review step: the user already said yes (e.g. inline in the chat). */
  startAtPin?: boolean;
};

type ConfirmActionSheetProps = {
  action: PendingAction | null;
  visible: boolean;
  onClose: () => void;
};

/**
 * Two steps: review what will happen, then prove it's you with the PIN.
 * Only after the PIN matches does the app tell the hub `pin_verified: true`.
 */
export function ConfirmActionSheet({ action, visible, onClose }: ConfirmActionSheetProps) {
  if (!action) return null;
  // A new key per action resets the steps and the typed PIN.
  return <ConfirmFlow key={action.actionId} action={action} visible={visible} onClose={onClose} />;
}

type Step = 'review' | 'pin';

function ConfirmFlow({
  action,
  visible,
  onClose,
}: {
  action: PendingAction;
  visible: boolean;
  onClose: () => void;
}) {
  const api = useApi();
  const toast = useToast();
  const [step, setStep] = useState<Step>(action.startAtPin ? 'pin' : 'review');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [lockSeconds, setLockSeconds] = useState(0);

  // Opened straight at the PIN: show a running lockout at once.
  useEffect(() => {
    if (!action.startAtPin) return;
    void pinLockRemainingMs().then((ms) => {
      if (ms > 0) setLockSeconds(Math.ceil(ms / 1_000));
    });
  }, [action.startAtPin]);

  // Counts the lockout down once a second.
  useEffect(() => {
    if (lockSeconds <= 0) return;
    const timer = setTimeout(() => setLockSeconds((seconds) => seconds - 1), 1_000);
    return () => clearTimeout(timer);
  }, [lockSeconds]);

  const cancel = () => {
    if (busy) return;
    onClose();
    action.callbacks.onSettled?.('cancelled');
    api.cancelAction(action.actionId).then(
      () => toast.show({ tone: 'info', message: 'Cancelled. Nothing changed.' }),
      (cancelError: unknown) => toast.show({ tone: 'error', message: toUserMessage(cancelError) }),
    );
  };

  const goToPin = async () => {
    tapHaptic();
    setStep('pin');
    const lockedForMs = await pinLockRemainingMs();
    if (lockedForMs > 0) setLockSeconds(Math.ceil(lockedForMs / 1_000));
  };

  const submit = async (value: string) => {
    setBusy(true);
    const check = await verifyPin(value).catch(() => null);
    if (!check) {
      errorHaptic();
      setBusy(false);
      setPin('');
      setError("Couldn't check the PIN on this phone. Try again.");
      return;
    }
    if (!check.ok) {
      errorHaptic();
      setBusy(false);
      setPin('');
      setShakeKey((key) => key + 1);
      if (check.reason === 'locked') {
        setError(null);
        setLockSeconds(Math.ceil(check.retryInMs / 1_000));
      } else {
        setError(
          `Wrong PIN. ${check.attemptsLeft} ${check.attemptsLeft === 1 ? 'try' : 'tries'} left.`,
        );
      }
      return;
    }
    try {
      followAction(await api.confirmAction(action.actionId), toast, action.callbacks);
    } catch (confirmError) {
      errorHaptic();
      toast.show({ tone: 'error', message: toUserMessage(confirmError) });
      action.callbacks.onSettled?.('failed');
    }
    onClose();
  };

  const changePin = (value: string) => {
    setError(null);
    setPin(value);
    if (value.length === PIN_LENGTH) void submit(value);
  };

  const locked = lockSeconds > 0;

  return (
    <BottomSheet
      visible={visible}
      onClose={cancel}
      dismissible={!busy}
      title={step === 'review' ? 'Confirm action' : 'Enter your PIN'}>
      {step === 'review' ? (
        <View style={styles.body}>
          <AppText variant="headline">{action.message}</AppText>
          <View style={styles.note}>
            <ShieldCheck size={16} color={colors.textSecondary} strokeWidth={2} />
            <AppText variant="footnote" tone="secondary" style={styles.noteText}>
              Nexus asks for your PIN before anything that can lose work.
            </AppText>
          </View>
          <View style={styles.buttons}>
            <GlassButton label="Cancel" onPress={cancel} style={styles.button} />
            <GlassButton
              label={action.confirmLabel}
              variant={action.destructive ? 'danger' : 'primary'}
              onPress={() => void goToPin()}
              style={styles.button}
            />
          </View>
        </View>
      ) : (
        <View style={[styles.body, styles.pinBody]}>
          <AppText variant="subhead" tone="secondary" align="center">
            {action.message}
          </AppText>
          <AppText
            variant="footnote"
            tone={locked ? 'warning' : 'danger'}
            align="center"
            style={styles.status}
            accessibilityLiveRegion="assertive">
            {locked
              ? `Too many wrong tries. Try again in ${formatWait(lockSeconds)}.`
              : (error ?? '')}
          </AppText>
          <PinPad
            value={pin}
            onChange={changePin}
            disabled={busy || locked}
            error={error !== null}
            shakeKey={shakeKey}
          />
          <GlassButton
            label="Cancel"
            size="sm"
            onPress={cancel}
            disabled={busy}
            style={styles.pinCancel}
          />
        </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.lg,
    paddingTop: spacing.xs,
  },
  pinBody: {
    alignItems: 'center',
  },
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  noteText: {
    flex: 1,
  },
  buttons: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  button: {
    flex: 1,
  },
  status: {
    minHeight: 18,
  },
  pinCancel: {
    alignSelf: 'center',
    marginTop: spacing.xs,
  },
});
