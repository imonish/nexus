import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { colors, spacing, withAlpha } from '@/constants/theme';

export type DayValue = {
  /** e.g. "Mon". */
  day: string;
  /** null = no data yet (a future day). */
  value: number | null;
  isToday?: boolean;
};

const CHART_HEIGHT = 96;

/**
 * One measure across the week as thin bars (one chart per measure, never two
 * scales on one chart). Bars have rounded data ends and a gap between them.
 * Only the selected bar (today by default) carries a value label; tap another
 * bar to read it. Screen readers get every value in the label instead.
 */
export function DayBars({
  title,
  days,
  format,
  total,
}: {
  title: string;
  days: DayValue[];
  format: (value: number) => string;
  /** Line under the title, e.g. "₹ 6,240 this week". */
  total?: string;
}) {
  const todayIndex = days.findIndex((entry) => entry.isToday);
  const lastWithData = days.reduce(
    (last, entry, index) => (entry.value !== null ? index : last),
    -1,
  );
  const [selected, setSelected] = useState(todayIndex >= 0 ? todayIndex : lastWithData);
  const max = Math.max(1, ...days.map((entry) => entry.value ?? 0));
  const current = days[selected];

  const spoken = days
    .map((entry) => `${entry.day}: ${entry.value === null ? 'no data' : format(entry.value)}`)
    .join(', ');

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.flex}>
          <AppText variant="subhead" weight="600">
            {title}
          </AppText>
          {total ? (
            <AppText variant="footnote" tone="secondary">
              {total}
            </AppText>
          ) : null}
        </View>
        {current && current.value !== null ? (
          <View style={styles.readout}>
            <AppText variant="headline" style={styles.tabular}>
              {format(current.value)}
            </AppText>
            <AppText variant="caption" tone="secondary">
              {current.isToday ? 'Today' : current.day}
            </AppText>
          </View>
        ) : null}
      </View>

      <View style={styles.plot} accessible accessibilityLabel={`${title}. ${spoken}`}>
        <View style={styles.baseline} />
        {days.map((entry, index) => {
          const height = entry.value === null ? 0 : Math.max(4, (entry.value / max) * CHART_HEIGHT);
          const active = index === selected;
          return (
            <Pressable
              key={entry.day}
              onPress={() => entry.value !== null && setSelected(index)}
              style={styles.slot}
              importantForAccessibility="no"
              accessibilityElementsHidden>
              <View style={styles.barArea}>
                {entry.value === null ? (
                  <View style={styles.empty} />
                ) : (
                  <View
                    style={[
                      styles.bar,
                      {
                        height,
                        backgroundColor: active ? colors.accent : withAlpha(colors.accent, 0.45),
                      },
                    ]}
                  />
                )}
              </View>
              <AppText
                variant="caption"
                tone={active ? 'primary' : 'tertiary'}
                weight={active ? '600' : '400'}>
                {entry.day.slice(0, 1)}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  flex: {
    flex: 1,
    gap: 2,
  },
  readout: {
    alignItems: 'flex-end',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  plot: {
    flexDirection: 'row',
    gap: 2,
  },
  baseline: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: CHART_HEIGHT,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.hairline,
  },
  slot: {
    flex: 1,
    alignItems: 'center',
    gap: spacing.xs,
  },
  barArea: {
    height: CHART_HEIGHT,
    width: '100%',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  bar: {
    width: '56%',
    maxWidth: 22,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  empty: {
    width: '56%',
    maxWidth: 22,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.hairline,
  },
});
