import { BellRing } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { AppText, BottomSheet, GlassButton } from '@/components/ui';
import { colors, spacing, withAlpha } from '@/constants/theme';
import { stopRinging, useRinging } from '@/lib/agent/ring';

const BADGE = 88;

/** Shown while this phone rings because someone used Find my phone. */
export function RingAlarm() {
  const ringing = useRinging((state) => state.ringing);

  return (
    <BottomSheet visible={ringing} onClose={stopRinging} title="Find my phone">
      <View style={styles.body}>
        <View style={styles.badge}>
          <BellRing size={40} color={colors.onAccent} strokeWidth={2} />
        </View>
        <AppText variant="title" align="center" accessibilityRole="header">
          This phone is ringing
        </AppText>
        <AppText variant="callout" tone="secondary" align="center">
          Someone pressed Ring in Nexus. It stops by itself after a minute.
        </AppText>
        <GlassButton label="Stop ringing" variant="primary" fullWidth onPress={stopRinging} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    alignItems: 'center',
    gap: spacing.md,
  },
  badge: {
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    boxShadow: `0 0 0 12px ${withAlpha(colors.accent, 0.18)}`,
    marginVertical: spacing.md,
  },
});
