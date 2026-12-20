import { useMutation } from '@tanstack/react-query';
import { Activity, Link2, Sparkles } from 'lucide-react-native';
import { useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { AppText, GlassButton, GlassCard, GlassTextField, StatusDot } from '@/components/ui';
import { colors, spacing, type Tone } from '@/constants/theme';
import { ApiError, toUserMessage } from '@/lib/api/errors';
import { parseHubUrl } from '@/lib/api/hubUrl';
import { normalizeHubUrl, toApiError } from '@/lib/api/real';
import { errorHaptic, successHaptic } from '@/lib/haptics';
import { HubClient } from '@/lib/hub/client';
import { useSession } from '@/lib/store/session';

import { OnboardingScreen } from './OnboardingScreen';

/** pair_device.py prints tokens of this length or longer. Anything shorter is a typo. */
const MIN_TOKEN_LENGTH = 20;
const DEVICE_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/**
 * Step 1 of pairing: hub address, device id and token, or demo mode.
 *
 * The token comes from `scripts\pair_device.py phone --kind phone` on the hub laptop. It is
 * checked with GET /me before anything is saved, then kept only in secure storage.
 */
export function ConnectStep() {
  const completePairing = useSession((state) => state.completePairing);
  const startDemo = useSession((state) => state.startDemo);
  const deviceRef = useRef<ComponentRef<typeof TextInput>>(null);
  const tokenRef = useRef<ComponentRef<typeof TextInput>>(null);

  const [address, setAddress] = useState('');
  const [addressTouched, setAddressTouched] = useState(false);
  const [deviceId, setDeviceId] = useState('phone');
  const [token, setToken] = useState('');
  const parsed = parseHubUrl(address);
  const hubUrl = parsed ? normalizeHubUrl(parsed) : null;
  const cleanId = deviceId.trim().toLowerCase();
  const cleanToken = token.trim();

  const test = useMutation({
    mutationFn: async (url: string) => {
      const started = Date.now();
      try {
        const health = await new HubClient({ hubUrl: url, deviceId: '', token: '' }).health();
        return { ms: Date.now() - started, version: health.version };
      } catch (error) {
        throw toApiError(error);
      }
    },
  });

  const pair = useMutation({
    mutationFn: async ({ url, id, secret }: { url: string; id: string; secret: string }) => {
      let me;
      try {
        me = await new HubClient({ hubUrl: url, deviceId: id, token: secret }).me();
      } catch (error) {
        const apiError = toApiError(error);
        if (apiError.status === 401) {
          throw new ApiError(
            'bad_token',
            'The hub did not accept this device id and token. Check both and try again.',
            401,
          );
        }
        throw apiError;
      }
      if (me.kind === 'owner') {
        throw new ApiError(
          'owner_token',
          'That is the owner token. Pair this phone with its own token.',
        );
      }
      try {
        await completePairing({ hubUrl: url, token: secret, deviceId: me.name });
      } catch {
        throw new ApiError('storage_failed', "This phone couldn't save the pairing. Try again.");
      }
    },
    onSuccess: () => successHaptic(),
    onError: () => errorHaptic(),
  });

  const demo = useMutation({ mutationFn: () => startDemo(), onError: () => errorHaptic() });

  const addressError =
    addressTouched && address.trim() !== '' && !hubUrl
      ? "That doesn't look like an address. Try http://legion:8000"
      : null;
  const idError =
    cleanId !== '' && !DEVICE_ID.test(cleanId)
      ? 'Small letters, numbers, - and _ only, as in pair_device.py.'
      : null;
  const canPair =
    hubUrl !== null &&
    DEVICE_ID.test(cleanId) &&
    cleanToken.length >= MIN_TOKEN_LENGTH &&
    !demo.isPending;

  const resetErrors = () => {
    if (pair.error) pair.reset();
  };

  return (
    <OnboardingScreen
      title="Connect your hub"
      subtitle="Nexus runs on your own laptop. Enter its address and this phone's pairing token.">
      <GlassCard>
        <View style={styles.form}>
          <GlassTextField
            label="Hub address"
            value={address}
            onChangeText={(text) => {
              setAddress(text);
              if (test.data || test.error) test.reset();
              resetErrors();
            }}
            onBlur={() => setAddressTouched(true)}
            placeholder="http://legion:8000"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            inputMode="url"
            textContentType="URL"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => deviceRef.current?.focus()}
            helper="Your laptop's Tailscale name or IP, and port 8000."
            error={addressError}
          />

          <View style={styles.testRow}>
            <GlassButton
              label="Test connection"
              size="sm"
              icon={Activity}
              loading={test.isPending}
              disabled={!hubUrl}
              onPress={() => {
                if (hubUrl) test.mutate(hubUrl);
              }}
            />
            {test.isSuccess ? (
              <StatusLine
                tone="success"
                text={`Reachable · ${test.data.ms} ms · v${test.data.version}`}
              />
            ) : null}
            {test.isError ? <StatusLine tone="danger" text={toUserMessage(test.error)} /> : null}
          </View>

          <GlassTextField
            ref={deviceRef}
            label="Device id"
            value={deviceId}
            onChangeText={(text) => {
              setDeviceId(text);
              resetErrors();
            }}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => tokenRef.current?.focus()}
            helper="The name you gave pair_device.py, e.g. phone."
            error={idError}
          />

          <GlassTextField
            ref={tokenRef}
            label="Pairing token"
            value={token}
            onChangeText={(text) => {
              setToken(text);
              resetErrors();
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            importantForAutofill="no"
            textContentType="none"
            returnKeyType="done"
            helper="Shown once by scripts\pair_device.py on the hub laptop. Never share it."
          />
        </View>
      </GlassCard>

      <View style={styles.actions}>
        <GlassButton
          label="Pair this phone"
          variant="primary"
          icon={Link2}
          fullWidth
          loading={pair.isPending}
          disabled={!canPair}
          onPress={() => {
            if (hubUrl) pair.mutate({ url: hubUrl, id: cleanId, secret: cleanToken });
          }}
        />
        {pair.isError ? (
          <AppText variant="footnote" tone="danger" align="center" accessibilityLiveRegion="polite">
            {toUserMessage(pair.error)}
          </AppText>
        ) : (
          <AppText variant="footnote" tone="tertiary" align="center">
            The token is checked with the hub, then kept in this phone&apos;s secure storage.
          </AppText>
        )}
      </View>

      <View style={styles.divider} accessible={false}>
        <View style={styles.line} />
        <AppText variant="footnote" tone="tertiary">
          or
        </AppText>
        <View style={styles.line} />
      </View>

      <View style={styles.actions}>
        <GlassButton
          label="Use demo mode"
          icon={Sparkles}
          fullWidth
          loading={demo.isPending}
          disabled={pair.isPending}
          onPress={() => demo.mutate()}
          accessibilityHint="Explore the app with sample data. No hub needed."
        />
        <AppText variant="footnote" tone="tertiary" align="center">
          Try everything with sample data. No hub needed.
        </AppText>
      </View>
    </OnboardingScreen>
  );
}

function StatusLine({ tone, text }: { tone: Tone; text: string }) {
  return (
    <View style={styles.statusLine} accessibilityLiveRegion="polite">
      <StatusDot tone={tone} size={8} />
      <AppText
        variant="footnote"
        tone={tone === 'danger' ? 'danger' : 'secondary'}
        style={styles.statusText}>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: spacing.xl,
  },
  testRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.md,
  },
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 1,
  },
  statusText: {
    flexShrink: 1,
  },
  actions: {
    gap: spacing.md,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  line: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.glass.border,
  },
});
