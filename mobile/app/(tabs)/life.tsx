import { router } from 'expo-router';
import {
  BarChart3,
  Bell,
  BellRing,
  CalendarCheck,
  Check,
  Plus,
  Repeat,
  X,
} from 'lucide-react-native';
import { Fragment, useCallback, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { PlacesCard } from '@/components/life/PlacesCard';
import { RoutineEditorSheet, type RoutineEditorTarget } from '@/components/life/RoutineEditorSheet';
import { SleepRow } from '@/components/life/SleepRow';
import { ListRow, RowDivider } from '@/components/ListRow';
import { QueryView } from '@/components/QueryView';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/components/SectionHeader';
import { StatTile } from '@/components/StatTile';
import {
  AppText,
  EmptyState,
  GlassCard,
  GlassPill,
  RoundGlassButton,
  SkeletonCard,
  useToast,
} from '@/components/ui';
import { colors, spacing, touchTarget, type Tone } from '@/constants/theme';
import { toUserMessage } from '@/lib/api/errors';
import type { CheckIn, DailyReport, Routine } from '@/lib/api/types';
import { formatDays, toISODate } from '@/lib/dates';
import { formatDayLabel, formatKcalEstimate, formatNumber } from '@/lib/format';
import { selectionHaptic } from '@/lib/haptics';
import { useAnswerCheckin } from '@/lib/hooks/mutations';
import { useCheckins, useDailyReport, useRoutines } from '@/lib/hooks/queries';
import { remindersSupported, useReminders } from '@/lib/reminders/reminders';
import { useNow } from '@/lib/hooks/useNow';
import { useRefresh } from '@/lib/hooks/useRefresh';

/** Done = blue, skipped = red, due = orange, later = neutral. */
function checkinStatus(
  checkin: CheckIn,
  routine: Routine | undefined,
  now: Date,
): { label: string; tone: Tone } {
  if (checkin.answer === 'yes') return { label: 'Done', tone: 'accent' };
  if (checkin.answer === 'no') return { label: 'Skipped', tone: 'danger' };
  const nowHHmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (routine && routine.time <= nowHHmm) return { label: 'Due', tone: 'warning' };
  return { label: 'Later', tone: 'neutral' };
}

function TodayCard({ report }: { report: DailyReport }) {
  return (
    <GlassCard>
      <AppText variant="callout">{report.summary}</AppText>
      <View style={styles.stats}>
        <StatTile
          flex={0.9}
          label="Check-ins"
          value={`${report.checkins_done}/${report.checkins_total}`}
        />
        <StatTile
          flex={1.6}
          label="Calories"
          value={report.kcal_max > 0 ? formatKcalEstimate(report.kcal_min, report.kcal_max) : '0'}
          unit="kcal"
          detail={
            report.kcal_max > 0
              ? `${formatNumber(report.kcal_min)}–${formatNumber(report.kcal_max)}`
              : undefined
          }
        />
        <StatTile
          label="Sleep"
          value={report.sleep_hours !== null ? String(report.sleep_hours) : '—'}
          unit={report.sleep_hours !== null ? 'h' : undefined}
        />
      </View>
    </GlassCard>
  );
}

export default function LifeScreen() {
  const now = useNow();
  const today = toISODate(now);
  const report = useDailyReport(today);
  const checkins = useCheckins(today);
  const routines = useRoutines();

  const { refetch: refetchReport } = report;
  const { refetch: refetchCheckins } = checkins;
  const { refetch: refetchRoutines } = routines;
  const refetchAll = useCallback(
    () => Promise.all([refetchReport(), refetchCheckins(), refetchRoutines()]),
    [refetchReport, refetchCheckins, refetchRoutines],
  );
  const { refreshing, onRefresh } = useRefresh(refetchAll);

  const toast = useToast();
  const answer = useAnswerCheckin(today);
  const [editing, setEditing] = useState<RoutineEditorTarget | null>(null);
  const reminders = useReminders();

  const respond = (id: string, value: 'yes' | 'no') => {
    selectionHaptic();
    answer.mutate(
      { id, answer: value },
      { onError: (error) => toast.show({ tone: 'error', message: toUserMessage(error) }) },
    );
  };

  const toggleReminders = async (on: boolean) => {
    if (!on) return reminders.turnOff();
    const granted = await reminders.turnOn();
    if (!granted) {
      toast.show({
        tone: 'error',
        message: 'Notifications are blocked for Nexus. Allow them in your phone settings.',
      });
    }
  };

  const routineById = new Map((routines.data ?? []).map((routine) => [routine.id, routine]));

  return (
    <Screen
      eyebrow={formatDayLabel(now)}
      title="Life"
      refreshing={refreshing}
      onRefresh={onRefresh}
      headerRight={
        <RoundGlassButton
          icon={Plus}
          size={44}
          tone="accent"
          accessibilityLabel="New routine"
          onPress={() => setEditing({ mode: 'new' })}
        />
      }>
      <QueryView
        query={report}
        loading={<SkeletonCard lines={2} />}
        errorTitle="Couldn't load today's summary">
        {(day) => <TodayCard report={day} />}
      </QueryView>
      <GlassCard padding={0} style={styles.reportLink}>
        <SleepRow date={today} hours={report.data?.sleep_hours ?? null} />
        <RowDivider />
        <ListRow
          icon={BarChart3}
          title="Weekly report"
          subtitle="Calories, spending, sleep and check-ins, day by day"
          onPress={() => router.push('/reports')}
        />
      </GlassCard>

      <SectionHeader title="Today's check-ins" />
      <QueryView
        query={checkins}
        errorTitle="Couldn't load check-ins"
        loading={<SkeletonCard lines={3} />}
        isEmpty={(list) => list.length === 0}
        empty={
          <EmptyState
            icon={CalendarCheck}
            title="No check-ins today"
            message="Routines that ask for a check-in show up here on their days."
          />
        }>
        {(list) => (
          <GlassCard padding={0}>
            {list.map((checkin, index) => {
              const routine = routineById.get(checkin.routine_id);
              const status = checkinStatus(checkin, routine, now);
              return (
                <Fragment key={checkin.id}>
                  {index > 0 ? <RowDivider /> : null}
                  <ListRow
                    icon={CalendarCheck}
                    iconTone={status.tone === 'neutral' ? 'accent' : status.tone}
                    title={routine?.title ?? 'Routine'}
                    subtitle={routine ? `At ${routine.time}` : undefined}
                    right={
                      checkin.answer === null ? (
                        <AnswerButtons
                          title={routine?.title ?? 'this routine'}
                          onAnswer={(value) => respond(checkin.id, value)}
                        />
                      ) : (
                        <GlassPill label={status.label} tone={status.tone} size="sm" />
                      )
                    }
                  />
                </Fragment>
              );
            })}
          </GlassCard>
        )}
      </QueryView>

      <SectionHeader title="Routines" />
      <QueryView
        query={routines}
        errorTitle="Couldn't load routines"
        loading={<SkeletonCard lines={4} />}
        isEmpty={(list) => list.length === 0}
        empty={
          <EmptyState
            icon={Repeat}
            title="No routines yet"
            message="Routines remind you at set times and can ask how it went."
            actionLabel="Add a routine"
            onAction={() => setEditing({ mode: 'new' })}
          />
        }>
        {(list) => (
          <GlassCard padding={0}>
            {list.map((routine, index) => (
              <Fragment key={routine.id}>
                {index > 0 ? <RowDivider /> : null}
                <ListRow
                  icon={Repeat}
                  iconTone="success"
                  onPress={() => setEditing({ mode: 'edit', routine })}
                  accessibilityHint="Edit this routine"
                  title={routine.title}
                  subtitle={`${routine.time} · ${formatDays(routine.days)}`}
                  right={
                    routine.ask_checkin ? (
                      <Bell
                        size={16}
                        color={colors.textSecondary}
                        accessibilityLabel="Asks for a check-in"
                      />
                    ) : undefined
                  }
                />
              </Fragment>
            ))}
          </GlassCard>
        )}
      </QueryView>

      {remindersSupported ? (
        <GlassCard padding={0} style={styles.reminders}>
          <ListRow
            icon={reminders.enabled ? BellRing : Bell}
            iconTone="warning"
            title="Reminders"
            subtitle={
              reminders.enabled
                ? 'On · this phone reminds you at each routine’s time'
                : 'Off · turn on to get a notification for each routine'
            }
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
        </GlassCard>
      ) : null}

      <PlacesCard date={today} />

      <RoutineEditorSheet target={editing} onClose={() => setEditing(null)} />
    </Screen>
  );
}

/** Two small round buttons: did it / skipped it. */
function AnswerButtons({
  title,
  onAnswer,
}: {
  title: string;
  onAnswer: (value: 'yes' | 'no') => void;
}) {
  return (
    <View style={styles.answers}>
      <RoundGlassButton
        icon={X}
        size={touchTarget}
        accessibilityLabel={`Skipped ${title}`}
        onPress={() => onAnswer('no')}
      />
      <RoundGlassButton
        icon={Check}
        size={touchTarget}
        tone="accent"
        accessibilityLabel={`Did ${title}`}
        onPress={() => onAnswer('yes')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  reportLink: {
    marginTop: spacing.md,
  },
  reminders: {
    marginTop: spacing.xl,
  },
  answers: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  stats: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
});
