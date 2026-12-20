import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { spacing } from '@/constants/theme';

type StatTileProps = {
  label: string;
  value: string;
  unit?: string;
  /** Small line under the number, e.g. the exact range behind an estimate. */
  detail?: string;
  /** Share of the row's width, so a wide value can get more room. */
  flex?: number;
};

/** Label + big thin number, used side by side inside a card. */
export function StatTile({ label, value, unit, detail, flex = 1 }: StatTileProps) {
  const spoken = [`${label}: ${value}${unit ? ` ${unit}` : ''}`, detail].filter(Boolean).join(', ');
  return (
    <View style={[styles.tile, { flex }]} accessible accessibilityLabel={spoken}>
      <AppText variant="caption" tone="secondary" numberOfLines={1}>
        {label}
      </AppText>
      <View style={styles.valueRow}>
        <AppText
          variant="stat"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={styles.value}>
          {value}
        </AppText>
        {unit ? (
          <AppText variant="footnote" tone="secondary" style={styles.unit}>
            {unit}
          </AppText>
        ) : null}
      </View>
      {detail ? (
        <AppText variant="caption" tone="tertiary" numberOfLines={1}>
          {detail}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    gap: spacing.xxs,
    minWidth: 0,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
  value: {
    flexShrink: 1,
  },
  unit: {
    marginBottom: 5,
  },
});
