import { useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';

import {
  AppText,
  BottomSheet,
  GlassButton,
  GlassPill,
  GlassTextField,
  useToast,
} from '@/components/ui';
import { colors, radii, spacing } from '@/constants/theme';
import { toUserMessage } from '@/lib/api/errors';
import {
  isMealResult,
  isReceiptResult,
  type BasketItem,
  type ReceiptResult,
} from '@/lib/api/types';
import { formatClock, formatINR, formatKcalRange, formatShortDate } from '@/lib/format';
import { errorHaptic, successHaptic } from '@/lib/haptics';
import { useUpdateBasketItem } from '@/lib/hooks/mutations';

import { STATUS } from './BasketItemRow';

const TITLE = { meal: 'Meal', receipt: 'Receipt', note: 'Note' } as const;

/** Details of one basket item. Notes and receipts can be corrected here. */
export function BasketItemSheet({
  item,
  onClose,
}: {
  item: BasketItem | null;
  onClose: () => void;
}) {
  return (
    <BottomSheet
      visible={item !== null}
      onClose={onClose}
      title={item ? TITLE[item.kind] : undefined}>
      {/* A key per item resets the edit fields when another item opens. */}
      {item ? <Details key={item.id} item={item} onClose={onClose} /> : null}
    </BottomSheet>
  );
}

function Details({ item, onClose }: { item: BasketItem; onClose: () => void }) {
  const status = STATUS[item.status];
  return (
    <View style={styles.body}>
      <View style={styles.meta}>
        <GlassPill label={status.label} tone={status.tone} size="sm" />
        <AppText variant="footnote" tone="secondary">
          {formatShortDate(item.created_at)} · {formatClock(item.created_at)}
        </AppText>
      </View>
      {item.image_url ? (
        <Image
          source={{ uri: item.image_url }}
          style={styles.photo}
          resizeMode="cover"
          accessibilityLabel={`${TITLE[item.kind]} photo`}
        />
      ) : null}

      {item.kind === 'note' ? (
        <NoteEditor item={item} onClose={onClose} />
      ) : item.status === 'pending' ? (
        <View style={styles.row}>
          <ActivityIndicator size="small" color={colors.textSecondary} />
          <AppText variant="callout" tone="secondary">
            {item.kind === 'meal'
              ? 'Your hub is estimating the calories…'
              : 'Your hub is reading the receipt…'}
          </AppText>
        </View>
      ) : item.status === 'failed' ? (
        <AppText variant="callout" tone="secondary">
          Your hub couldn&apos;t read this photo. A sharper, well-lit photo usually works.
        </AppText>
      ) : isMealResult(item.result) ? (
        <View style={styles.table}>
          {item.result.items.map((food, index) => (
            <View key={`${food.name}-${index}`} style={styles.tableRow}>
              <AppText variant="callout" style={styles.flex}>
                {food.name}
              </AppText>
              <AppText variant="callout" tone="secondary">
                {food.portion}
              </AppText>
            </View>
          ))}
          <View style={[styles.tableRow, styles.totalRow]}>
            <AppText variant="headline" style={styles.flex}>
              Estimate
            </AppText>
            <AppText variant="headline">
              {formatKcalRange(item.result.kcal_min, item.result.kcal_max)}
            </AppText>
          </View>
        </View>
      ) : isReceiptResult(item.result) ? (
        <ReceiptEditor item={item} receipt={item.result} onClose={onClose} />
      ) : null}
    </View>
  );
}

function useSave(onClose: () => void) {
  const toast = useToast();
  const update = useUpdateBasketItem();
  const save = (id: string, patch: Parameters<typeof update.mutate>[0]['patch']) =>
    update.mutate(
      { id, patch },
      {
        onSuccess: () => {
          successHaptic();
          toast.show({ tone: 'success', message: 'Saved.' });
          onClose();
        },
        onError: (error) => {
          errorHaptic();
          toast.show({ tone: 'error', message: toUserMessage(error) });
        },
      },
    );
  return { save, saving: update.isPending };
}

function NoteEditor({ item, onClose }: { item: BasketItem; onClose: () => void }) {
  const [text, setText] = useState(item.text ?? '');
  const { save, saving } = useSave(onClose);
  const changed = text.trim() !== (item.text ?? '').trim();
  return (
    <View style={styles.body}>
      <GlassTextField
        label="Note"
        value={text}
        onChangeText={setText}
        multiline
        maxLength={2_000}
        editable={!saving}
      />
      <GlassButton
        label="Save"
        variant="primary"
        fullWidth
        loading={saving}
        disabled={!changed || text.trim().length === 0}
        onPress={() => save(item.id, { text: text.trim() })}
      />
    </View>
  );
}

/** The hub can misread a receipt, so the important fields can be fixed by hand. */
function ReceiptEditor({
  item,
  receipt,
  onClose,
}: {
  item: BasketItem;
  receipt: ReceiptResult;
  onClose: () => void;
}) {
  const [merchant, setMerchant] = useState(receipt.merchant);
  const [amount, setAmount] = useState(String(receipt.amount));
  const [category, setCategory] = useState(receipt.category);
  const { save, saving } = useSave(onClose);

  const parsed = Number(amount.replace(/[,₹\s]/g, ''));
  const amountError =
    Number.isFinite(parsed) && parsed >= 0 ? null : 'Enter an amount like 450 or 450.50';
  const changed =
    merchant.trim() !== receipt.merchant ||
    parsed !== receipt.amount ||
    category.trim() !== receipt.category;

  return (
    <View style={styles.body}>
      <AppText variant="footnote" tone="secondary">
        Read as {formatINR(receipt.amount)} at {receipt.merchant}. Fix anything the hub got wrong.
      </AppText>
      <GlassTextField label="Shop" value={merchant} onChangeText={setMerchant} editable={!saving} />
      <GlassTextField
        label="Amount (₹)"
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        error={amountError}
        editable={!saving}
      />
      <GlassTextField
        label="Category"
        value={category}
        onChangeText={setCategory}
        editable={!saving}
      />
      <GlassButton
        label="Save changes"
        variant="primary"
        fullWidth
        loading={saving}
        disabled={!changed || amountError !== null || merchant.trim().length === 0}
        onPress={() =>
          save(item.id, {
            result: {
              ...receipt,
              merchant: merchant.trim(),
              amount: parsed,
              category: category.trim() || receipt.category,
            },
          })
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.md,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  photo: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radii.control,
    backgroundColor: colors.wash,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  table: {
    borderRadius: radii.control,
    backgroundColor: colors.wash,
    paddingHorizontal: spacing.lg,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  totalRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  flex: {
    flex: 1,
  },
});
