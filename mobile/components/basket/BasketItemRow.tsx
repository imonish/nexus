import { Receipt, StickyNote, Utensils, type LucideIcon } from 'lucide-react-native';
import { Image, StyleSheet, View } from 'react-native';

import { AppText, GlassCard, GlassPill } from '@/components/ui';
import { spacing, toneColors, withAlpha, type Tone } from '@/constants/theme';
import {
  isMealResult,
  isReceiptResult,
  type BasketItem,
  type BasketKind,
  type BasketStatus,
} from '@/lib/api/types';
import { formatClock, formatINR, formatKcalRange } from '@/lib/format';

const KIND: Record<BasketKind, { icon: LucideIcon; tone: Tone; photoLabel: string }> = {
  meal: { icon: Utensils, tone: 'warning', photoLabel: 'Meal photo' },
  receipt: { icon: Receipt, tone: 'accent', photoLabel: 'Receipt photo' },
  note: { icon: StickyNote, tone: 'success', photoLabel: 'Note' },
};

/** Brief colours: done = blue, in progress = orange, failed = red. */
export const STATUS: Record<BasketStatus, { label: string; tone: Tone }> = {
  pending: { label: 'Pending', tone: 'warning' },
  processed: { label: 'Processed', tone: 'accent' },
  failed: { label: 'Failed', tone: 'danger' },
};

function describe(item: BasketItem): { title: string; detail: string; amount?: string } {
  const time = formatClock(item.created_at);
  if (item.kind === 'note') return { title: item.text ?? 'Empty note', detail: time };
  if (item.status === 'failed') {
    return { title: KIND[item.kind].photoLabel, detail: `${time} · Couldn't read this photo` };
  }
  if (item.status === 'pending' || !item.result) {
    return {
      title: KIND[item.kind].photoLabel,
      detail: `${time} · ${item.kind === 'meal' ? 'Estimating calories…' : 'Reading the receipt…'}`,
    };
  }
  if (isMealResult(item.result)) {
    const names = item.result.items.map((food) => food.name);
    const title =
      names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(' & ');
    return {
      title,
      detail: `${time} · ${formatKcalRange(item.result.kcal_min, item.result.kcal_max)}`,
    };
  }
  if (isReceiptResult(item.result)) {
    return {
      title: item.result.merchant,
      detail: `${time} · ${item.result.category}`,
      amount: formatINR(item.result.amount),
    };
  }
  return { title: KIND[item.kind].photoLabel, detail: time };
}

/** One basket entry: thumbnail or kind icon, what the hub found, and its status badge. */
export function BasketItemRow({
  item,
  onPress,
  note,
}: {
  item: BasketItem;
  onPress?: () => void;
  /** Extra line, e.g. "92% match" in search results. */
  note?: string;
}) {
  const kind = KIND[item.kind];
  const status = STATUS[item.status];
  const { title, detail, amount } = describe(item);
  const Icon = kind.icon;
  const color = toneColors[kind.tone];

  return (
    <GlassCard
      padding={spacing.lg}
      onPress={onPress}
      accessibilityHint={onPress ? 'Opens the details' : undefined}
      accessibilityLabel={`${title}, ${detail}${amount ? `, ${amount}` : ''}, ${status.label}`}>
      <View style={styles.row}>
        {item.image_url ? (
          <Image
            source={{ uri: item.image_url }}
            style={styles.thumb}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <View
            style={[styles.thumb, styles.iconThumb, { backgroundColor: withAlpha(color, 0.16) }]}>
            <Icon size={20} color={color} strokeWidth={2} />
          </View>
        )}
        <View style={styles.text}>
          <AppText variant="callout" weight="500" numberOfLines={2}>
            {title}
          </AppText>
          <AppText variant="footnote" tone="secondary" numberOfLines={1}>
            {note ? `${detail} · ${note}` : detail}
          </AppText>
        </View>
        <View style={styles.right}>
          {amount ? (
            <AppText variant="headline" weight="400" style={styles.amount}>
              {amount}
            </AppText>
          ) : null}
          <GlassPill label={status.label} tone={status.tone} size="sm" />
        </View>
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: 14,
  },
  iconThumb: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    gap: 2,
  },
  right: {
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
  amount: {
    fontVariant: ['tabular-nums'],
  },
});
