import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import {
  AppText,
  BottomSheet,
  GlassButton,
  GlassPill,
  GlassTextField,
  useToast,
} from '@/components/ui';
import { colors, radii, spacing, touchTarget } from '@/constants/theme';
import { toUserMessage } from '@/lib/api/errors';
import type { Routine, RoutineInput } from '@/lib/api/types';
import { errorHaptic, selectionHaptic, successHaptic } from '@/lib/haptics';
import { useDeleteRoutine, useSaveRoutine } from '@/lib/hooks/mutations';

/** 0 = Sunday, like the hub. */
const DAYS = [
  { day: 0, short: 'S', name: 'Sunday' },
  { day: 1, short: 'M', name: 'Monday' },
  { day: 2, short: 'T', name: 'Tuesday' },
  { day: 3, short: 'W', name: 'Wednesday' },
  { day: 4, short: 'T', name: 'Thursday' },
  { day: 5, short: 'F', name: 'Friday' },
  { day: 6, short: 'S', name: 'Saturday' },
] as const;

const PRESETS = [
  { label: 'Every day', days: [0, 1, 2, 3, 4, 5, 6] },
  { label: 'Weekdays', days: [1, 2, 3, 4, 5] },
  { label: 'Weekends', days: [0, 6] },
] as const;

const MINUTE_STEP = 5;
const pad = (value: number) => String(value).padStart(2, '0');
const sameDays = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((day) => b.includes(day));

export type RoutineEditorTarget = { mode: 'new' } | { mode: 'edit'; routine: Routine };

/** Create or edit a routine: name, time, days, and whether it asks "did you do it?". */
export function RoutineEditorSheet({
  target,
  onClose,
}: {
  target: RoutineEditorTarget | null;
  onClose: () => void;
}) {
  return (
    <BottomSheet
      visible={target !== null}
      onClose={onClose}
      title={target?.mode === 'edit' ? 'Edit routine' : 'New routine'}>
      {target ? (
        <Editor
          key={target.mode === 'edit' ? target.routine.id : 'new'}
          routine={target.mode === 'edit' ? target.routine : null}
          onClose={onClose}
        />
      ) : null}
    </BottomSheet>
  );
}

function Editor({ routine, onClose }: { routine: Routine | null; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveRoutine();
  const remove = useDeleteRoutine();
  const [initialHour, initialMinute] = (routine?.time ?? '08:00').split(':').map(Number);
  const [title, setTitle] = useState(routine?.title ?? '');
  const [hour, setHour] = useState(initialHour ?? 8);
  const [minute, setMinute] = useState(initialMinute ?? 0);
  const [days, setDays] = useState<number[]>(routine?.days ?? [1, 2, 3, 4, 5]);
  const [askCheckin, setAskCheckin] = useState(routine?.ask_checkin ?? true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const busy = save.isPending || remove.isPending;

  const titleError = title.trim().length > 60 ? 'Keep it under 60 characters' : null;
  const valid = title.trim().length > 0 && !titleError && days.length > 0;

  const fail = (error: unknown) => {
    errorHaptic();
    toast.show({ tone: 'error', message: toUserMessage(error) });
  };

  const submit = () => {
    const input: RoutineInput = {
      title: title.trim(),
      time: `${pad(hour)}:${pad(minute)}`,
      days: [...days].sort(),
      ask_checkin: askCheckin,
    };
    save.mutate(
      { id: routine?.id, input },
      {
        onSuccess: () => {
          successHaptic();
          toast.show({ tone: 'success', message: routine ? 'Routine updated.' : 'Routine added.' });
          onClose();
        },
        onError: fail,
      },
    );
  };

  const deleteRoutine = () => {
    if (!routine) return;
    remove.mutate(routine.id, {
      onSuccess: () => {
        toast.show({ tone: 'info', message: `“${routine.title}” deleted.` });
        onClose();
      },
      onError: fail,
    });
  };

  const toggleDay = (day: number) => {
    selectionHaptic();
    setDays((current) =>
      current.includes(day) ? current.filter((entry) => entry !== day) : [...current, day],
    );
  };

  return (
    <View style={styles.body}>
      <GlassTextField
        label="Name"
        value={title}
        onChangeText={setTitle}
        placeholder="e.g. Evening walk"
        maxLength={80}
        error={titleError}
        editable={!busy}
        autoFocus={!routine}
      />

      <View style={styles.group}>
        <AppText variant="footnote" tone="secondary" weight="600">
          Time
        </AppText>
        <View style={styles.time}>
          <Stepper
            label="Hour"
            value={hour}
            onChange={(next) => setHour((next + 24) % 24)}
            step={1}
          />
          <AppText variant="largeTitle" style={styles.colon}>
            :
          </AppText>
          <Stepper
            label="Minute"
            value={minute}
            onChange={(next) => setMinute((next + 60) % 60)}
            step={MINUTE_STEP}
          />
        </View>
      </View>

      <View style={styles.group}>
        <AppText variant="footnote" tone="secondary" weight="600">
          Days
        </AppText>
        <View style={styles.days} accessibilityRole="none">
          {DAYS.map((entry) => {
            const on = days.includes(entry.day);
            return (
              <Pressable
                key={entry.day}
                onPress={() => toggleDay(entry.day)}
                disabled={busy}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={entry.name}
                style={[styles.day, on ? styles.dayOn : styles.dayOff]}>
                <AppText
                  variant="subhead"
                  weight="600"
                  style={{ color: on ? colors.onAccent : colors.text }}>
                  {entry.short}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.presets}>
          {PRESETS.map((preset) => (
            <GlassPill
              key={preset.label}
              label={preset.label}
              size="sm"
              selected={sameDays(days, preset.days)}
              onPress={() => setDays([...preset.days])}
            />
          ))}
        </View>
        {days.length === 0 ? (
          <AppText variant="footnote" tone="danger">
            Pick at least one day.
          </AppText>
        ) : null}
      </View>

      <View style={styles.switchRow}>
        <View style={styles.flex}>
          <AppText variant="callout">Ask if I did it</AppText>
          <AppText variant="footnote" tone="secondary">
            Adds a check-in on Life, with Done and Skip on the reminder
          </AppText>
        </View>
        <Switch
          value={askCheckin}
          onValueChange={setAskCheckin}
          disabled={busy}
          trackColor={{ false: colors.glass.track, true: colors.accent }}
          thumbColor={colors.white}
          accessibilityLabel="Ask if I did it"
        />
      </View>

      <GlassButton
        label={routine ? 'Save changes' : 'Add routine'}
        variant="primary"
        fullWidth
        loading={save.isPending}
        disabled={!valid || remove.isPending}
        onPress={submit}
      />
      {routine ? (
        confirmDelete ? (
          <View style={styles.confirm}>
            <GlassButton
              label="Keep it"
              onPress={() => setConfirmDelete(false)}
              disabled={busy}
              style={styles.flex}
            />
            <GlassButton
              label="Delete"
              variant="danger"
              loading={remove.isPending}
              onPress={deleteRoutine}
              style={styles.flex}
            />
          </View>
        ) : (
          <GlassButton
            label="Delete routine"
            icon={Trash2}
            fullWidth
            disabled={busy}
            onPress={() => setConfirmDelete(true)}
          />
        )
      ) : null}
    </View>
  );
}

/** A big two-digit number with up / down buttons. Simple, works with any screen reader. */
function Stepper({
  label,
  value,
  onChange,
  step,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
  step: number;
}) {
  const nudge = (direction: 1 | -1) => {
    selectionHaptic();
    onChange(value + direction * step);
  };
  return (
    <View
      style={styles.stepper}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: pad(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) =>
        nudge(event.nativeEvent.actionName === 'increment' ? 1 : -1)
      }>
      <Pressable onPress={() => nudge(1)} hitSlop={6} style={styles.nudge}>
        <ChevronUp size={22} color={colors.textSecondary} strokeWidth={2.4} />
      </Pressable>
      <AppText variant="largeTitle" style={styles.number}>
        {pad(value)}
      </AppText>
      <Pressable onPress={() => nudge(-1)} hitSlop={6} style={styles.nudge}>
        <ChevronDown size={22} color={colors.textSecondary} strokeWidth={2.4} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.lg,
  },
  group: {
    gap: spacing.sm,
  },
  time: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    borderRadius: radii.control,
    backgroundColor: colors.wash,
    paddingVertical: spacing.xs,
  },
  colon: {
    marginBottom: spacing.xs,
  },
  stepper: {
    alignItems: 'center',
  },
  nudge: {
    width: touchTarget,
    height: touchTarget - 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  number: {
    fontVariant: ['tabular-nums'],
    minWidth: 52,
    textAlign: 'center',
  },
  days: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  day: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayOn: {
    backgroundColor: colors.accent,
  },
  dayOff: {
    backgroundColor: colors.wash,
  },
  presets: {
    flexDirection: 'row',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  confirm: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  flex: {
    flex: 1,
  },
});
