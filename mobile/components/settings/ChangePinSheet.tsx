import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, BottomSheet, PinPad, useToast } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { errorHaptic, successHaptic } from '@/lib/haptics';
import { isEasyToGuess, PIN_LENGTH, pinLockRemainingMs, verifyPin } from '@/lib/security/pin';
import { formatWait } from '@/lib/format';
import { useSession } from '@/lib/store/session';

type Step = 'current' | 'new' | 'repeat';

const PROMPT: Record<Step, string> = {
  current: 'Enter your current PIN',
  new: 'Choose a new PIN',
  repeat: 'Enter the new PIN again',
};

/**
 * Change the PIN: prove you know the old one first (same 5-try lockout as
 * everywhere), then type the new one twice. Only a new salted hash is saved.
 */
export function ChangePinSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Change PIN">
      {visible ? <Flow onDone={onClose} /> : null}
    </BottomSheet>
  );
}

function Flow({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const savePin = useSession((state) => state.savePin);
  const [step, setStep] = useState<Step>('current');
  const [pin, setPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [lockSeconds, setLockSeconds] = useState(0);

  useEffect(() => {
    void pinLockRemainingMs().then((ms) => {
      if (ms > 0) setLockSeconds(Math.ceil(ms / 1_000));
    });
  }, []);

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const timer = setTimeout(() => setLockSeconds((seconds) => seconds - 1), 1_000);
    return () => clearTimeout(timer);
  }, [lockSeconds]);

  const reject = (message: string | null) => {
    errorHaptic();
    setPin('');
    setShakeKey((key) => key + 1);
    setError(message);
  };

  const submit = async (value: string) => {
    if (step === 'current') {
      setBusy(true);
      const check = await verifyPin(value).catch(() => null);
      setBusy(false);
      if (!check) return reject("Couldn't check the PIN. Try again.");
      if (!check.ok) {
        if (check.reason === 'locked') {
          setLockSeconds(Math.ceil(check.retryInMs / 1_000));
          return reject(null);
        }
        return reject(
          `Wrong PIN. ${check.attemptsLeft} ${check.attemptsLeft === 1 ? 'try' : 'tries'} left.`,
        );
      }
      setPin('');
      setStep('new');
      return;
    }
    if (step === 'new') {
      if (isEasyToGuess(value)) return reject('Too easy to guess. Try another.');
      setNewPin(value);
      setPin('');
      setStep('repeat');
      return;
    }
    if (value !== newPin) {
      setStep('new');
      setNewPin('');
      return reject("The PINs didn't match. Choose a new PIN again.");
    }
    setBusy(true);
    try {
      await savePin(value);
      successHaptic();
      toast.show({ tone: 'success', message: 'PIN changed.' });
      onDone();
    } catch {
      setBusy(false);
      reject("Couldn't save the new PIN. Try again.");
    }
  };

  const change = (value: string) => {
    setError(null);
    setPin(value);
    if (value.length === PIN_LENGTH) void submit(value);
  };

  const locked = lockSeconds > 0;
  return (
    <View style={styles.body}>
      <AppText variant="headline" align="center">
        {PROMPT[step]}
      </AppText>
      <AppText
        variant="footnote"
        tone={locked ? 'warning' : 'danger'}
        align="center"
        style={styles.status}
        accessibilityLiveRegion="assertive">
        {locked ? `Too many wrong tries. Try again in ${formatWait(lockSeconds)}.` : (error ?? '')}
      </AppText>
      <PinPad
        value={pin}
        onChange={change}
        disabled={busy || locked}
        error={error !== null}
        shakeKey={shakeKey}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    alignItems: 'center',
    gap: spacing.md,
    paddingTop: spacing.xs,
  },
  status: {
    minHeight: 18,
  },
});
