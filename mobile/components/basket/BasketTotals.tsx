import { StyleSheet, View } from 'react-native';

import { StatTile } from '@/components/StatTile';
import { GlassCard } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { isMealResult, isReceiptResult, type BasketItem } from '@/lib/api/types';
import { formatINR, formatKcalEstimate, formatNumber } from '@/lib/format';

/** Adds up what the hub found: calorie range from meals, money from receipts. */
export function basketTotals(items: BasketItem[]) {
  const meals = items.map((item) => item.result).filter(isMealResult);
  const receipts = items.map((item) => item.result).filter(isReceiptResult);
  return {
    kcalMin: meals.reduce((sum, meal) => sum + meal.kcal_min, 0),
    kcalMax: meals.reduce((sum, meal) => sum + meal.kcal_max, 0),
    spent: receipts.reduce((sum, receipt) => sum + receipt.amount, 0),
    pending: items.filter((item) => item.status === 'pending').length,
  };
}

export function BasketTotals({ items }: { items: BasketItem[] }) {
  const totals = basketTotals(items);
  return (
    <GlassCard>
      <View style={styles.row}>
        <StatTile
          flex={1.6}
          label="Calories"
          value={totals.kcalMax > 0 ? formatKcalEstimate(totals.kcalMin, totals.kcalMax) : '0'}
          unit="kcal"
          detail={
            totals.kcalMax > 0
              ? `${formatNumber(totals.kcalMin)}–${formatNumber(totals.kcalMax)}`
              : undefined
          }
        />
        <StatTile flex={1.3} label="Spent" value={formatINR(totals.spent)} />
        <StatTile flex={0.9} label="Pending" value={String(totals.pending)} />
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
});
