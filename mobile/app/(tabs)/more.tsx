import { useMutation } from '@tanstack/react-query';
import Constants from 'expo-constants';
import {
  Activity,
  BarChart3,
  Bell,
  Database,
  KeyRound,
  Info,
  LogOut,
  MapPin,
  Navigation,
  ScrollText,
  Server,
  Volume2,
  WifiOff,
} from 'lucide-react-native';
import { Fragment, useState } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, Switch, View } from 'react-native';

import { ActivityRow } from '@/components/ActivityRow';
import { AppearancePicker } from '@/components/AppearancePicker';
import { HomeLookPicker } from '@/components/HomeLookPicker';
import { ConnectionPill } from '@/components/ConnectionPill';
import { ChangePinSheet } from '@/components/settings/ChangePinSheet';
import { ListRow, RowDivider } from '@/components/ListRow';
import { QueryView } from '@/components/QueryView';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/components/SectionHeader';
import {
  AppText,
  BottomSheet,
  EmptyState,
  GlassButton,
  GlassCard,
  SkeletonCard,
  useToast,
} from '@/components/ui';
import { colors, spacing } from '@/constants/theme';
import { useLocationSharing } from '@/lib/agent/locationSharing';
import { useAutoSpeak } from '@/lib/assistant/speech';
import { toUserMessage } from '@/lib/api/errors';
import { getMockHub } from '@/lib/api/mock';
import { timeAgo } from '@/lib/format';
import { errorHaptic } from '@/lib/haptics';
import { useAuditLog } from '@/lib/hooks/queries';
import { useApi } from '@/lib/hooks/useApi';
import { useNow } from '@/lib/hooks/useNow';
import { remindersSupported, useReminders } from '@/lib/reminders/reminders';
import { usePlaces } from '@/lib/places/geofence';
import { selectApiMode, useSession } from '@/lib/store/session';

/** The lion's licence (CC BY) asks for these names to be shown. */
const CREDITS =
  'Lion: “Panthera spelaea” by Joanna Kobierska, lion base by Ken Barthelmey, CC BY. ' +
  'Splat version by Three Blocks (threejs-blocks.com/license). Re-lit and animated for Nexus. ' +
  'Icons by Lucide (ISC). Font: Host Grotesk (SIL OFL 1.1).';

export default function MoreScreen() {
  const api = useApi();
  const toast = useToast();
  const now = useNow();
  const hubUrl = useSession((state) => state.hubUrl);
  const demoMode = useSession((state) => state.demoMode);
  const reset = useSession((state) => state.reset);
  const isMock = useSession(selectApiMode) === 'mock';
  const recent = useAuditLog(5);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [unpairOpen, setUnpairOpen] = useState(false);
  const [changePinOpen, setChangePinOpen] = useState(false);
  const paired = useSession((state) => state.paired);
  const preferDemo = useSession((state) => state.preferDemo);
  const setPreferDemo = useSession((state) => state.setPreferDemo);
  const reminders = useReminders();
  const autoSpeak = useAutoSpeak();

  const toggleReminders = async (on: boolean) => {
    if (!on) return reminders.turnOff();
    if (!(await reminders.turnOn())) {
      toast.show({
        tone: 'error',
        message: 'Notifications are blocked for Nexus. Allow them in your phone settings.',
      });
    }
  };

  const connectionTest = useMutation({
    mutationFn: async () => {
      const started = Date.now();
      await api.health();
      return Date.now() - started;
    },
    onSuccess: (ms) =>
      toast.show({
        tone: 'success',
        message: `Hub is reachable · ${ms} ms${isMock ? ' (demo)' : ''}`,
      }),
    onError: (error) => toast.show({ tone: 'error', message: toUserMessage(error) }),
  });

  // Clearing the session flips the gate in the root layout, which swaps the
  // tabs for the pairing screen. Nothing to navigate by hand.
  const unpair = useMutation({
    mutationFn: async () => {
      // Without a hub there is nobody to log for, so Android must stop watching home and college.
      await usePlaces.getState().turnOff();
      await reset();
    },
    onError: () => {
      errorHaptic();
      toast.show({ tone: 'error', message: "Couldn't reset this phone. Try again." });
    },
  });

  const sharing = useLocationSharing();
  const sharingSubtitle = sharing.enabled
    ? 'On · while Nexus is open'
    : 'Off · Find my phone shows the last place it was seen';

  const toggleSharing = async (on: boolean) => {
    if (!on) {
      await sharing.turnOff();
      return;
    }
    const result = await sharing.turnOn();
    if (result === 'denied') {
      toast.show({
        tone: 'error',
        message: 'Location is blocked for Nexus. Allow it in your phone settings.',
      });
    }
  };

  const leaveLabel = demoMode ? 'Leave demo mode' : 'Unpair this phone';

  return (
    <Screen title="More">
      <SectionHeader title="This phone" first />
      <GlassCard padding={0}>
        <ListRow
          icon={MapPin}
          title="Find my phone"
          subtitle="See it on a map and make it ring"
          onPress={() => router.push('/find-phone')}
        />
        <RowDivider />
        <ListRow
          icon={Navigation}
          iconTone="success"
          title="Share location"
          subtitle={sharingSubtitle}
          right={
            <Switch
              value={sharing.enabled}
              disabled={sharing.busy}
              onValueChange={toggleSharing}
              trackColor={{ false: colors.glass.track, true: colors.accent }}
              thumbColor={colors.white}
              accessibilityLabel="Share this phone's location with your hub"
            />
          }
        />
      </GlassCard>

      <SectionHeader title="Recent activity" />
      <QueryView
        query={recent}
        errorTitle="Couldn't load activity"
        loading={<SkeletonCard lines={4} />}
        isEmpty={(page) => page.items.length === 0}
        empty={
          <EmptyState
            icon={ScrollText}
            title="No activity yet"
            message="Every action on your devices is logged here."
          />
        }>
        {(page) => (
          <GlassCard padding={0}>
            {page.items.map((entry, index) => (
              <Fragment key={entry.id}>
                {index > 0 ? <RowDivider /> : null}
                <ActivityRow entry={entry} when={timeAgo(entry.at, now)} />
              </Fragment>
            ))}
          </GlassCard>
        )}
      </QueryView>

      <GlassCard padding={0} style={styles.after}>
        <ListRow
          icon={ScrollText}
          iconTone="neutral"
          title="All activity"
          subtitle="Everything done on your devices"
          onPress={() => router.push('/activity')}
        />
        <RowDivider />
        <ListRow
          icon={BarChart3}
          title="Weekly report"
          subtitle="Calories, spending, sleep and check-ins"
          onPress={() => router.push('/reports')}
        />
      </GlassCard>

      <SectionHeader title="Settings" />
      <GlassCard padding={0}>
        {remindersSupported ? (
          <>
            <ListRow
              icon={Bell}
              iconTone="warning"
              title="Routine reminders"
              subtitle={reminders.enabled ? 'On' : 'Off'}
              right={
                <Switch
                  value={reminders.enabled}
                  disabled={reminders.busy}
                  onValueChange={(on) => void toggleReminders(on)}
                  trackColor={{ false: colors.glass.track, true: colors.accent }}
                  thumbColor={colors.white}
                  accessibilityLabel="Routine reminders"
                />
              }
            />
            <RowDivider />
          </>
        ) : null}
        <ListRow
          icon={Volume2}
          iconTone="success"
          title="Read voice answers aloud"
          subtitle="When you ask by voice, Nexus answers by voice"
          right={
            <Switch
              value={autoSpeak.on}
              onValueChange={autoSpeak.set}
              trackColor={{ false: colors.glass.track, true: colors.accent }}
              thumbColor={colors.white}
              accessibilityLabel="Read voice answers aloud"
            />
          }
        />
        <RowDivider />
        <ListRow
          icon={KeyRound}
          iconTone="accent"
          title="Change PIN"
          subtitle="Needed for closing apps, lock and shut down"
          onPress={() => setChangePinOpen(true)}
        />
        <RowDivider />
        {paired ? (
          <ListRow
            icon={Database}
            iconTone="neutral"
            title="Use demo data"
            subtitle={
              preferDemo
                ? 'On · showing sample data, your hub is untouched'
                : 'Off · showing your real hub'
            }
            right={
              <Switch
                value={preferDemo}
                onValueChange={setPreferDemo}
                trackColor={{ false: colors.glass.track, true: colors.accent }}
                thumbColor={colors.white}
                accessibilityLabel="Use demo data instead of your hub"
              />
            }
          />
        ) : (
          <ListRow
            icon={Database}
            iconTone="neutral"
            title="Connect your real hub"
            subtitle="Leave demo mode and pair with the hub on your laptop"
            onPress={() => setUnpairOpen(true)}
          />
        )}
      </GlassCard>

      <SectionHeader title="Home screen" />
      <HomeLookPicker />

      <SectionHeader title="Colours" />
      <AppearancePicker />

      <SectionHeader title="Connection" />
      <GlassCard padding={0}>
        <ListRow
          icon={Server}
          iconTone={isMock ? 'accent' : 'success'}
          title={isMock ? 'Demo hub' : 'Your hub'}
          subtitle={
            demoMode ? 'Sample data, no hub needed' : (hubUrl?.replace(/^https?:\/\//, '') ?? '')
          }
          right={<ConnectionPill />}
        />
        <RowDivider />
        <ListRow
          icon={Activity}
          iconTone="warning"
          title="Test connection"
          subtitle="Checks that the hub answers"
          onPress={() => connectionTest.mutate()}
          disabled={connectionTest.isPending}
          right={
            connectionTest.isPending ? (
              <ActivityIndicator size="small" color={colors.text} />
            ) : undefined
          }
        />
        {isMock ? (
          <>
            <RowDivider />
            <ListRow
              icon={WifiOff}
              iconTone="neutral"
              title="Simulate a dropped connection"
              subtitle="Watch the app reconnect and catch up"
              onPress={() => getMockHub().simulateDrop()}
            />
          </>
        ) : null}
        <RowDivider />
        <ListRow
          icon={LogOut}
          iconTone="danger"
          title={leaveLabel}
          titleTone="danger"
          subtitle={demoMode ? 'Back to the pairing screen' : 'Forget this hub on this phone'}
          onPress={() => setUnpairOpen(true)}
        />
      </GlassCard>

      <SectionHeader title="App" />
      <GlassCard padding={0}>
        <ListRow
          icon={Info}
          iconTone="neutral"
          title="About Nexus"
          onPress={() => setAboutOpen(true)}
        />
      </GlassCard>

      <BottomSheet
        visible={unpairOpen}
        onClose={() => setUnpairOpen(false)}
        dismissible={!unpair.isPending}
        title={`${leaveLabel}?`}>
        <View style={styles.sheetBody}>
          <AppText variant="callout" tone="secondary">
            {demoMode
              ? 'The sample data and your PIN are removed from this phone.'
              : 'This phone forgets the hub address, its access key and your PIN. You can pair it again any time with a new code from the hub.'}
          </AppText>
          <View style={styles.buttons}>
            <GlassButton
              label="Cancel"
              onPress={() => setUnpairOpen(false)}
              disabled={unpair.isPending}
              style={styles.button}
            />
            <GlassButton
              label={demoMode ? 'Leave' : 'Unpair'}
              variant="danger"
              loading={unpair.isPending}
              onPress={() => unpair.mutate()}
              style={styles.button}
            />
          </View>
        </View>
      </BottomSheet>

      <ChangePinSheet visible={changePinOpen} onClose={() => setChangePinOpen(false)} />

      <BottomSheet visible={aboutOpen} onClose={() => setAboutOpen(false)} title="About Nexus">
        <View style={styles.sheetBody}>
          <AppText variant="callout" tone="secondary">
            Nexus is a personal, local-first AI hub. This app talks straight to the hub on your own
            laptop over Tailscale, with no cloud in between.
          </AppText>
          <View style={styles.infoTable}>
            <InfoRow label="Version" value={Constants.expoConfig?.version ?? '—'} />
            <InfoRow label="Mode" value={isMock ? 'Demo (sample data)' : 'Real hub'} />
          </View>
          <AppText variant="footnote" tone="secondary">
            {CREDITS}
          </AppText>
          <GlassButton
            label="Done"
            variant="primary"
            fullWidth
            onPress={() => setAboutOpen(false)}
          />
        </View>
      </BottomSheet>
    </Screen>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow} accessible accessibilityLabel={`${label}: ${value}`}>
      <AppText variant="subhead" tone="secondary">
        {label}
      </AppText>
      <AppText variant="subhead">{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  after: {
    marginTop: spacing.md,
  },
  sheetBody: {
    gap: spacing.xl,
  },
  buttons: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  button: {
    flex: 1,
  },
  infoTable: {
    borderRadius: 18,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.wash,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
  },
});
