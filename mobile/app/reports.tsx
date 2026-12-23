import { router } from 'expo-router';
import { ChevronLeft, ChevronRight, FileBarChart } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { QueryView } from '@/components/QueryView';
import { DayBars, type DayValue } from '@/components/reports/DayBars';
import { HabitList } from '@/components/reports/HabitList';
import { Screen } from '@/components/Screen';
import { AppText, EmptyState, GlassCard, RoundGlassButton, SkeletonCard } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { ApiError } from '@/lib/api/errors';
import type { DailyReport, WeeklyReport } from '@/lib/api/types';
import { addDays, fromISODate, startOfWeek, toISODate } from '@/lib/dates';
import { formatINR, formatNumber } from '@/lib/format';
import { useWeeklyReport } from '@/lib/hooks/queries';
import { useNow } from '@/lib/hooks/useNow';
import { useRefresh } from '@/lib/hooks/useRefresh';

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "15 – 21 Dec" */
function weekLabel(start: Date): string {
  const end = addDays(start, 6);
  const sameMonth = start.getMonth() === end.getMonth();
  return `${start.getDate()}${sameMonth ? '' : ` ${MONTHS[start.getMonth()]}`} – ${end.getDate()} ${MONTHS[end.getMonth()]}`;
}

/** Seven slots, Monday first; days the hub hasn't reported yet stay empty. */
function series(
  report: WeeklyReport,
  today: string,
  pick: (day: DailyReport) => number | null,
): DayValue[] {
  return DAY_NAMES.map((name, index) => {
    const date = toISODate(addDays(fromISODate(report.week_start), index));
    const day = report.days.find((entry) => entry.date === date);
    return { day: name, value: day ? pick(day) : null, isToday: date === today };
  });
}

export default function ReportsScreen() {
  const now = useNow();
  const today = toISODate(now);
  const thisWeek = startOfWeek(now);
  const [offset, setOffset] = useState(0);
  const weekStart = addDays(thisWeek, -7 * offset);
  const report = useWeeklyReport(toISODate(weekStart));
  const { refreshing, onRefresh } = useRefresh(report.refetch);

  return (
    <Screen
      title="Weekly report"
      eyebrow={offset === 0 ? 'This week' : offset === 1 ? 'Last week' : `${offset} weeks ago`}
      onBack={() => router.back()}
      withTabBar={false}
      refreshing={refreshing}
      onRefresh={onRefresh}>
      <View style={styles.weekNav}>
        <RoundGlassButton
          icon={ChevronLeft}
          size={44}
          accessibilityLabel="Previous week"
          onPress={() => setOffset((value) => value + 1)}
        />
        <AppText variant="headline" align="center" style={styles.weekLabel}>
          {weekLabel(weekStart)}
        </AppText>
        <RoundGlassButton
          icon={ChevronRight}
          size={44}
          accessibilityLabel="Next week"
          disabled={offset === 0}
          onPress={() => setOffset((value) => Math.max(0, value - 1))}
        />
      </View>

      <QueryView
        query={report}
        errorTitle="Couldn't load this week"
        loadingError={
          report.error instanceof ApiError && report.error.status === 404 ? (
            <EmptyState
              icon={FileBarChart}
              title="No report for this week"
              message="Your hub makes a report once a week has data."
            />
          ) : undefined
        }
        loading={
          <View style={styles.list}>
            <SkeletonCard lines={2} />
            <SkeletonCard lines={4} />
            <SkeletonCard lines={4} />
          </View>
        }>
        {(week) => <WeekView week={week} today={today} />}
      </QueryView>
    </Screen>
  );
}

function WeekView({ week, today }: { week: WeeklyReport; today: string }) {
  const days = week.days;
  const sum = (pick: (day: DailyReport) => number) =>
    days.reduce((total, day) => total + pick(day), 0);
  // A day without meal photos was not a day without food, so it does not count.
  const mealDays = days.filter((day) => day.kcal_max > 0);
  const avgKcal = Math.round(
    sum((day) => (day.kcal_min + day.kcal_max) / 2) / Math.max(1, mealDays.length),
  );
  const sleepDays = days.filter((day) => day.sleep_hours !== null);
  const avgSleep =
    sleepDays.reduce((total, day) => total + (day.sleep_hours ?? 0), 0) /
    Math.max(1, sleepDays.length);
  const done = sum((day) => day.checkins_done);
  const total = sum((day) => day.checkins_total);

  return (
    <View style={styles.list}>
      <GlassCard>
        <AppText variant="callout">{week.summary}</AppText>
      </GlassCard>
      <GlassCard>
        <DayBars
          title="Calories"
          total={
            mealDays.length ? `About ${formatNumber(avgKcal)} kcal a day` : 'No meal photos yet'
          }
          days={series(week, today, (day) => Math.round((day.kcal_min + day.kcal_max) / 2))}
          format={(value) => `${formatNumber(value)} kcal`}
        />
      </GlassCard>
      <GlassCard>
        <DayBars
          title="Spending"
          total={`${formatINR(sum((day) => day.spent))} this week`}
          days={series(week, today, (day) => day.spent)}
          format={formatINR}
        />
      </GlassCard>
      <GlassCard>
        <DayBars
          title="Sleep"
          total={
            sleepDays.length ? `${avgSleep.toFixed(1)} h a night on average` : 'No sleep data yet'
          }
          days={series(week, today, (day) => day.sleep_hours)}
          format={(value) => `${value.toFixed(1)} h`}
        />
      </GlassCard>
      <GlassCard>
        <DayBars
          title="Check-ins done"
          total={
            total ? `${done} of ${total} (${Math.round((done / total) * 100)}%)` : 'No check-ins'
          }
          days={series(week, today, (day) => day.checkins_done)}
          format={(value) => `${value} done`}
        />
      </GlassCard>
      {week.habits.length > 0 ? <HabitList habits={week.habits} /> : null}
      <AppText variant="caption" tone="tertiary" align="center">
        Tap a bar to see that day. Calories are the middle of each day’s estimate.
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  weekNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  weekLabel: {
    flex: 1,
  },
  list: {
    gap: spacing.md,
  },
});
