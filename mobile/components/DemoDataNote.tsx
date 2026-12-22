import { FlaskConical } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { colors, spacing, withAlpha } from '@/constants/theme';
import { isLiveFeature, type HubFeature } from '@/lib/api/client';
import { selectApiMode, useSession } from '@/lib/store/session';

type ComingFeature = Exclude<HubFeature, 'devices' | 'assistant'>;

/** When each feature reaches the real hub, in the 15-day sprint plan. */
const COMING: Record<ComingFeature, string> = {
  basket: 'Day 11',
  life: 'Day 12',
  reports: 'Day 14',
  activity: 'Day 9',
};

/**
 * A small note under a screen's title while the app talks to the real hub but this feature
 * still shows demo data, so sample numbers are never mistaken for real ones.
 * Shows nothing in demo mode (everything is demo there) or once the feature is live.
 */
export function DemoDataNote({ feature }: { feature: ComingFeature }) {
  const mode = useSession(selectApiMode);
  if (mode !== 'real' || isLiveFeature(mode, feature)) return null;
  return (
    <View
      style={styles.pill}
      accessible
      accessibilityLabel={`Demo data. This part reaches your hub on ${COMING[feature]}.`}>
      <FlaskConical size={13} color={colors.warning} strokeWidth={2.2} />
      <AppText variant="caption" tone="warning" weight="600">
        Demo data · real on {COMING[feature]}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    marginTop: spacing.xs,
    borderRadius: 999,
    backgroundColor: withAlpha(colors.warning, 0.14),
  },
});
