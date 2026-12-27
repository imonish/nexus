import { KeyRound } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, GlassPill, PinPad, PressableScale, useToast } from '@/components/ui';
import { spacing, touchTarget } from '@/constants/theme';
import { errorHaptic } from '@/lib/haptics';
import { isEasyToGuess, PIN_LENGTH } from '@/lib/security/pin';
import { useSession } from '@/lib/store/session';

import { OnboardingScreen } from './OnboardingScreen';

/** Step 2 of pairing: choose a 4-digit PIN, then type it again to confirm. */
export function PinSetupStep() {
  const demoMode = useSession((state) => state.demoMode);
  const hubUrl = useSession((state) => state.hubUrl);
  const savePin = useSession((state) => state.savePin);
  const reset = useSession((state) => state.reset);
  const toast = useToast();

  const [firstPin, setFirstPin] = useState<string | null>(null);
  const [entry, setEntry] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [saving, setSaving] = useState(false);

  const fail = (message: string) => {
    errorHaptic();
    setError(message);
    setShakeKey((key) => key + 1);
    setFirstPin(null);
    setEntry('');
  };

  const finish = async (pin: string) => {
    if (firstPin === null) {
      if (isEasyToGuess(pin)) {
        fail('Too easy to guess. Avoid repeats and runs like 1234.');
        return;
      }
      setFirstPin(pin);
      setEntry('');
      return;
    }
    if (pin !== firstPin) {
      fail("Those didn't match. Start again.");
      return;
    }
    setSaving(true);
    try {
      // Saving flips the pairing gate in the root layout, which opens the app.
      await savePin(pin);
      toast.show({ tone: 'success', message: 'PIN saved. Nexus is ready.' });
    } catch {
      setSaving(false);
      fail("Couldn't save the PIN on this phone. Try again.");
    }
  };

  const change = (value: string) => {
    setError(null);
    setEntry(value);
    // Let the last dot fill in before moving on.
    if (value.length === PIN_LENGTH) setTimeout(() => void finish(value), 180);
  };

  const leave = async () => {
    try {
      await reset();
    } catch {
      toast.show({ tone: 'error', message: "Couldn't reset this phone. Try again." });
    }
  };

  const confirming = firstPin !== null;

  return (
    <OnboardingScreen
      icon={KeyRound}
      title={confirming ? 'Repeat your PIN' : 'Create a PIN'}
      subtitle={
        confirming
          ? 'Type the same 4 digits again, to make sure you remember them.'
          : "You'll use it to confirm risky actions, like closing an app or shutting down a laptop."
      }>
      <View style={styles.body}>
        <GlassPill
          label={
            demoMode
              ? 'Sample data · not connected'
              : `Paired · ${hubUrl?.replace(/^https?:\/\//, '') ?? 'hub'}`
          }
          tone={demoMode ? 'warning' : 'success'}
          size="sm"
        />
        <AppText
          variant="footnote"
          tone="danger"
          align="center"
          style={styles.error}
          accessibilityLiveRegion="assertive">
          {error ?? ''}
        </AppText>
        <PinPad
          value={entry}
          onChange={change}
          disabled={saving}
          error={error !== null}
          shakeKey={shakeKey}
        />
        <PressableScale
          onPress={() => void leave()}
          disabled={saving}
          haptic={false}
          scaleTo={0.97}
          style={styles.link}>
          <AppText variant="subhead" tone="accent">
            {demoMode ? 'Connect your laptop instead' : 'Use a different hub'}
          </AppText>
        </PressableScale>
      </View>
    </OnboardingScreen>
  );
}

const styles = StyleSheet.create({
  body: {
    alignItems: 'center',
    gap: spacing.lg,
  },
  error: {
    minHeight: 18,
  },
  link: {
    minHeight: touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
});
