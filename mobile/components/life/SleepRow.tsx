import { Moon } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ListRow } from '@/components/ListRow';
import { AppText, BottomSheet, GlassButton, useToast } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { toUserMessage } from '@/lib/api/errors';
import { successHaptic } from '@/lib/haptics';
import { useSaveSleep } from '@/lib/hooks/mutations';

import { Stepper } from './Stepper';

const USUAL_HOURS = 7.5;

/** How long you slept: the one number of the weekly report that no photo or check-in can give. */
export function SleepRow({ date, hours }: { date: string; hours: number | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ListRow
        icon={Moon}
        title="Sleep last night"
        subtitle={hours === null ? 'Tap to add how long you slept' : `${hours} h · tap to change`}
        onPress={() => setOpen(true)}
      />
      <BottomSheet visible={open} onClose={() => setOpen(false)} title="Sleep last night">
        {open ? <SleepEditor date={date} hours={hours} onClose={() => setOpen(false)} /> : null}
      </BottomSheet>
    </>
  );
}

function SleepEditor({
  date,
  hours,
  onClose,
}: {
  date: string;
  hours: number | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const save = useSaveSleep();
  const [value, setValue] = useState(hours ?? USUAL_HOURS);
  const submit = () =>
    save.mutate(
      { date, hours: value },
      {
        onSuccess: () => {
          successHaptic();
          onClose();
        },
        onError: (error) => toast.show({ tone: 'error', message: toUserMessage(error) }),
      },
    );
  return (
    <View style={styles.body}>
      <Stepper
        label="Hours of sleep"
        value={value}
        step={0.5}
        onChange={(next) => setValue(Math.min(24, Math.max(0, next)))}
        format={(shown) => `${shown} h`}
      />
      <AppText variant="footnote" tone="secondary" align="center">
        Used in your daily summary and the weekly report.
      </AppText>
      <GlassButton
        label="Save"
        variant="primary"
        fullWidth
        loading={save.isPending}
        onPress={submit}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.lg,
  },
});
