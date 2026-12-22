import { BellRing } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { useActionFlow } from '@/components/actions/ActionFlowProvider';
import { BatteryReadout } from '@/components/device/Vitals';
import { AppText, GlassButton, GlassCard, GlassPill } from '@/components/ui';
import { spacing } from '@/constants/theme';
import type { Device } from '@/lib/api/types';

type PhoneStatusCardProps = {
  phone: Device;
  /** Where it is, or the phone's name when it has shared no location. */
  title: string;
  detail: string;
  /** More buttons under Ring, e.g. Directions when there is a location. */
  children?: ReactNode;
};

/** Status, battery and Ring. It needs no location, so a phone with GPS off can still be rung. */
export function PhoneStatusCard({ phone, title, detail, children }: PhoneStatusCardProps) {
  const { run } = useActionFlow();
  const [ringing, setRinging] = useState(false);

  const ring = () =>
    run(
      phone.id,
      { type: 'ring' },
      {
        onStarted: () => setRinging(true),
        onSettled: () => setRinging(false),
      },
    );

  return (
    <>
      <GlassCard>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <AppText variant="headline" numberOfLines={2}>
              {title}
            </AppText>
            <AppText variant="footnote" tone="secondary">
              {detail}
            </AppText>
          </View>
          <GlassPill
            label={phone.online ? 'Online' : 'Offline'}
            tone={phone.online ? 'success' : 'neutral'}
            size="sm"
          />
        </View>

        <BatteryReadout battery={phone.battery} style={styles.battery} />

        <View style={styles.buttons}>
          <GlassButton
            label={ringing ? 'Ringing…' : 'Ring'}
            icon={BellRing}
            variant="primary"
            loading={ringing}
            onPress={ring}
            accessibilityHint={`Plays a loud sound on ${phone.name}, even on silent`}
            fullWidth
          />
          {children}
        </View>
      </GlassCard>

      <AppText variant="footnote" tone="secondary" align="center" style={styles.note}>
        Ring plays a sound for up to a minute, even when the phone is on silent.
      </AppText>
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  headerText: {
    flex: 1,
    gap: spacing.xxs,
  },
  battery: {
    marginTop: spacing.lg,
  },
  buttons: {
    gap: spacing.md,
    marginTop: spacing.xl,
  },
  note: {
    paddingHorizontal: spacing.lg,
  },
});
