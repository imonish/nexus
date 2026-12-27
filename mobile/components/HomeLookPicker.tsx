import { Check } from 'lucide-react-native';
import { Fragment } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { ListRow, RowDivider } from '@/components/ListRow';
import { AppText, GlassCard } from '@/components/ui';
import { colors, spacing, touchTarget } from '@/constants/theme';
import { tapHaptic } from '@/lib/haptics';
import { LION_VIEWS, useLion } from '@/lib/lion/store';

/** Which of the three Homes to show, and whether the lion is live or a picture. */
export function HomeLookPicker() {
  const view = useLion((state) => state.view);
  const setView = useLion((state) => state.setView);
  const motion = useLion((state) => state.motion);
  const setMotion = useLion((state) => state.setMotion);

  return (
    <GlassCard padding={0}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Home screen">
        {LION_VIEWS.map(({ id, name, description }) => (
          <Fragment key={id}>
            <Pressable
              onPress={() => {
                tapHaptic();
                setView(id);
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: view === id }}
              accessibilityLabel={`${name}. ${description}`}
              style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}>
              <View style={styles.text}>
                <AppText variant="callout" weight="500">
                  {name}
                </AppText>
                <AppText variant="footnote" tone="secondary" numberOfLines={2}>
                  {description}
                </AppText>
              </View>
              {view === id ? (
                <View style={styles.check}>
                  <Check size={14} color={colors.onAccent} strokeWidth={3} />
                </View>
              ) : null}
            </Pressable>
            <RowDivider />
          </Fragment>
        ))}
      </View>
      <ListRow
        title="Live 3D lion"
        subtitle={
          motion === 'live' ? 'On · switch it off to save battery' : 'Off · Home shows a picture'
        }
        right={
          <Switch
            value={motion === 'live'}
            onValueChange={(on) => setMotion(on ? 'live' : 'still')}
            trackColor={{ false: colors.glass.track, true: colors.accent }}
            thumbColor={colors.white}
            accessibilityLabel="Live 3D lion"
          />
        }
      />
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: touchTarget + spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  pressed: {
    backgroundColor: colors.wash,
  },
  text: {
    flex: 1,
    gap: spacing.xxs,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
});
