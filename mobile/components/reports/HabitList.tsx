import { StyleSheet, View } from 'react-native';

import { AppText, GlassCard, ProgressBar } from '@/components/ui';
import { spacing } from '@/constants/theme';
import type { Habit } from '@/lib/api/types';

/** How often each routine was done this week, e.g. Gym 3 of 4 (NX-1402). */
export function HabitList({ habits }: { habits: Habit[] }) {
  return (
    <GlassCard>
      <AppText variant="headline">Routines</AppText>
      <View style={styles.list}>
        {habits.map((habit) => (
          <View
            key={habit.title}
            accessible
            accessibilityLabel={`${habit.title}: ${habit.done} of ${habit.total}`}
            style={styles.habit}>
            <View style={styles.row}>
              <AppText variant="callout" numberOfLines={1} style={styles.title}>
                {habit.title}
              </AppText>
              <AppText variant="callout" tone="secondary">
                {habit.done} of {habit.total}
              </AppText>
            </View>
            <ProgressBar value={(100 * habit.done) / Math.max(1, habit.total)} />
          </View>
        ))}
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: spacing.md,
    marginTop: spacing.md,
  },
  habit: {
    gap: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  title: {
    flex: 1,
  },
});
