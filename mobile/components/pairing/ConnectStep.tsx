import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { Keyboard, Link2, Sparkles } from 'lucide-react-native';
import { useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { AppText, GlassButton, GlassCard, GlassTextField } from '@/components/ui';
import { colors, spacing } from '@/constants/theme';
import { ApiError, toUserMessage } from '@/lib/api/errors';
import { parseHubUrl } from '@/lib/api/hubUrl';
import { normalizeHubUrl, toApiError } from '@/lib/api/real';
import { errorHaptic, successHaptic } from '@/lib/haptics';
import { HubClient } from '@/lib/hub/client';
import { formatCode, hubName, isFullCode, readOffer, type JoinOffer } from '@/lib/hub/joinCode';
import { useSession } from '@/lib/store/session';

import { OnboardingScreen } from './OnboardingScreen';

const STEPS = [
  'On the laptop, open “Pair a phone”. It shows a QR code.',
  'Scan it with this phone’s camera.',
  'Tap the link, then “Open Nexus”.',
];

/**
 * Step 1 of pairing. The QR code on the laptop opens this screen with the hub's address and a
 * code that works once (scripts/pair_phone.py). The same two things can be typed. The app swaps
 * the code for its own token, which goes straight into secure storage.
 *
 * A link never connects by itself: any web page could hold one, so the owner sees the address
 * and taps Connect.
 */
export function ConnectStep() {
  const offer = readOffer(useLocalSearchParams());
  const completePairing = useSession((state) => state.completePairing);
  const startDemo = useSession((state) => state.startDemo);

  const join = useMutation({
    mutationFn: async ({ hubUrl, code }: JoinOffer) => {
      const url = normalizeHubUrl(hubUrl);
      let joined;
      try {
        joined = await new HubClient({ hubUrl: url, deviceId: '', token: '' }).join(code);
      } catch (error) {
        const apiError = toApiError(error);
        if (apiError.status === 401) {
          throw new ApiError(
            'bad_code',
            'This code is wrong, used or too old. Open “Pair a phone” on the laptop for a new one.',
            401,
          );
        }
        throw apiError;
      }
      try {
        await completePairing({ hubUrl: url, token: joined.token, deviceId: joined.device_id });
      } catch {
        throw new ApiError('storage_failed', "This phone couldn't save the pairing. Try again.");
      }
    },
    onSuccess: () => successHaptic(),
    onError: () => errorHaptic(),
  });
  const demo = useMutation({ mutationFn: () => startDemo(), onError: () => errorHaptic() });

  const error = join.error ? (
    <AppText variant="footnote" tone="danger" align="center" accessibilityLiveRegion="polite">
      {toUserMessage(join.error)}
    </AppText>
  ) : null;

  if (offer && !join.isError) {
    return (
      <OnboardingScreen title="Connect to your laptop?" subtitle={hubName(offer.hubUrl)}>
        <View style={styles.actions}>
          <GlassButton
            label="Connect"
            variant="primary"
            icon={Link2}
            fullWidth
            loading={join.isPending}
            onPress={() => join.mutate(offer)}
          />
          <AppText variant="footnote" tone="tertiary" align="center">
            Only connect if you just scanned the code on your own laptop.
          </AppText>
        </View>
      </OnboardingScreen>
    );
  }

  return (
    <OnboardingScreen
      title="Connect your laptop"
      subtitle="You do this once. After that, Nexus works wherever you are.">
      <GlassCard>
        <View style={styles.steps}>
          {STEPS.map((step, index) => (
            <View key={step} style={styles.step}>
              <View style={styles.number}>
                <AppText variant="subhead" weight="600" tone="accent">
                  {index + 1}
                </AppText>
              </View>
              <AppText variant="callout" style={styles.stepText}>
                {step}
              </AppText>
            </View>
          ))}
          <AppText variant="footnote" tone="secondary">
            Tailscale must be on, on the laptop and on this phone.
          </AppText>
        </View>
      </GlassCard>

      {error}
      <TypeCode
        hub={offer ? hubName(offer.hubUrl) : ''}
        loading={join.isPending}
        disabled={demo.isPending}
        onChange={() => join.error && join.reset()}
        onJoin={(typed) => join.mutate(typed)}
      />

      <View style={styles.actions}>
        <GlassButton
          label="Use demo mode"
          icon={Sparkles}
          fullWidth
          loading={demo.isPending}
          disabled={join.isPending}
          onPress={() => demo.mutate()}
          accessibilityHint="Explore the app with sample data. No hub needed."
        />
        <AppText variant="footnote" tone="tertiary" align="center">
          Try everything with sample data. No laptop needed.
        </AppText>
      </View>
    </OnboardingScreen>
  );
}

type TypeCodeProps = {
  hub: string;
  loading: boolean;
  disabled: boolean;
  onChange: () => void;
  onJoin: (offer: JoinOffer) => void;
};

/** For a phone whose camera can't do it: the address and the code, by hand. */
function TypeCode({ hub, loading, disabled, onChange, onJoin }: TypeCodeProps) {
  const codeRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState(hub);
  const [touched, setTouched] = useState(false);
  const [code, setCode] = useState('');
  const hubUrl = parseHubUrl(address);

  if (!open) {
    return (
      <GlassButton
        label="Type a code instead"
        icon={Keyboard}
        fullWidth
        disabled={disabled}
        onPress={() => setOpen(true)}
      />
    );
  }
  const submit = () => {
    if (hubUrl && isFullCode(code)) onJoin({ hubUrl, code });
  };
  return (
    <GlassCard>
      <View style={styles.form}>
        <GlassTextField
          label="Laptop address"
          value={address}
          onChangeText={(text) => {
            setAddress(text);
            onChange();
          }}
          onBlur={() => setTouched(true)}
          placeholder="100.101.102.103:8000"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          inputMode="url"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => codeRef.current?.focus()}
          error={
            touched && address.trim() !== '' && !hubUrl
              ? 'Copy it as the laptop shows it, for example 100.101.102.103:8000'
              : null
          }
        />
        <GlassTextField
          ref={codeRef}
          label="Code"
          value={code}
          onChangeText={(text) => {
            setCode(formatCode(text));
            onChange();
          }}
          placeholder="K7MP-2XQA"
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          importantForAutofill="no"
          returnKeyType="done"
          onSubmitEditing={submit}
          helper="Both are under the QR code. The code works once, for 10 minutes."
        />
        <GlassButton
          label="Connect"
          variant="primary"
          icon={Link2}
          fullWidth
          loading={loading}
          disabled={disabled || !hubUrl || !isFullCode(code)}
          onPress={submit}
        />
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  steps: {
    gap: spacing.lg,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  stepText: {
    flex: 1,
  },
  number: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.wash,
  },
  form: {
    gap: spacing.xl,
  },
  actions: {
    gap: spacing.md,
  },
});
