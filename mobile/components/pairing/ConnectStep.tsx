import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { Link2, ScanLine, Sparkles } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { AppText, GlassButton } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { ApiError, toUserMessage } from '@/lib/api/errors';
import { normalizeHubUrl, toApiError } from '@/lib/api/real';
import { errorHaptic, successHaptic } from '@/lib/haptics';
import { HubClient } from '@/lib/hub/client';
import { hubName, readOffer, type JoinOffer } from '@/lib/hub/joinCode';
import { useSession } from '@/lib/store/session';

import { OnboardingScreen } from './OnboardingScreen';
import { QrScanner } from './QrScanner';
import { TypeCode } from './TypeCode';

/**
 * Step 1 of pairing. The laptop shows a QR code with the hub's address and a code that works once
 * (scripts/devices/pair_phone.py). The app scans it, swaps the code for its own token and is connected.
 * The same two things can be typed.
 *
 * Scanning here connects at once: pointing the camera at the laptop is the owner's yes. A link
 * from outside the app does not, because any web page could hold one, so it asks first.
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
      subtitle="Open “Pair a phone” on the laptop, then scan the code it shows.">
      {join.isError ? (
        <View style={styles.actions}>
          {error}
          <GlassButton
            label="Scan again"
            variant="primary"
            icon={ScanLine}
            fullWidth
            onPress={() => join.reset()}
          />
        </View>
      ) : (
        <QrScanner connecting={join.isPending} onScan={(scanned) => join.mutate(scanned)} />
      )}
      <TypeCode
        hub={offer ? hubName(offer.hubUrl) : ''}
        loading={join.isPending}
        disabled={demo.isPending}
        onChange={() => join.error && join.reset()}
        onJoin={(typed) => join.mutate(typed)}
      />

      <View style={styles.actions}>
        <GlassButton
          label="Look around without a laptop"
          icon={Sparkles}
          fullWidth
          loading={demo.isPending}
          disabled={join.isPending}
          onPress={() => demo.mutate()}
          accessibilityHint="Explore the app with sample data. No hub needed."
        />
        <AppText variant="footnote" tone="tertiary" align="center">
          This shows sample data. It does not connect your laptop.
        </AppText>
      </View>
    </OnboardingScreen>
  );
}

const styles = StyleSheet.create({
  actions: {
    gap: spacing.md,
  },
});
