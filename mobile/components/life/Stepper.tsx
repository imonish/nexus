import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { colors, touchTarget } from '@/constants/theme';
import { selectionHaptic } from '@/lib/haptics';

const pad = (value: number) => String(value).padStart(2, '0');

/** A big number with up / down buttons. Simple, works with any screen reader. */
export function Stepper({
  label,
  value,
  onChange,
  step,
  format = pad,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
  step: number;
  /** How to show the number; two digits if you don't say. */
  format?: (value: number) => string;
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
      accessibilityValue={{ text: format(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) =>
        nudge(event.nativeEvent.actionName === 'increment' ? 1 : -1)
      }>
      <Pressable onPress={() => nudge(1)} hitSlop={6} style={styles.nudge}>
        <ChevronUp size={22} color={colors.textSecondary} strokeWidth={2.4} />
      </Pressable>
      <AppText variant="largeTitle" style={styles.number}>
        {format(value)}
      </AppText>
      <Pressable onPress={() => nudge(-1)} hitSlop={6} style={styles.nudge}>
        <ChevronDown size={22} color={colors.textSecondary} strokeWidth={2.4} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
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
});
