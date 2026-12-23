import { Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, GlassButton, useScrollSheetToEnd, useToast } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { toUserMessage } from '@/lib/api/errors';
import type { BasketItem } from '@/lib/api/types';
import { errorHaptic } from '@/lib/haptics';
import { useDeleteBasketItem } from '@/lib/hooks/mutations';

/** Deletes one basket item, after a second tap: the hub keeps no copy. */
export function DeleteItem({ item, onDeleted }: { item: BasketItem; onDeleted: () => void }) {
  const toast = useToast();
  const remove = useDeleteBasketItem();
  const [asking, setAsking] = useState(false);
  const scrollToEnd = useScrollSheetToEnd();
  const what = item.kind === 'note' ? 'note' : 'photo';

  const deleteItem = () =>
    remove.mutate(item.id, {
      onSuccess: () => {
        toast.show({ tone: 'info', message: item.kind === 'note' ? 'Note deleted.' : 'Deleted.' });
        onDeleted();
      },
      onError: (error) => {
        errorHaptic();
        toast.show({ tone: 'error', message: toUserMessage(error) });
      },
    });

  if (!asking) {
    return (
      <GlassButton
        label={`Delete ${what}`}
        icon={Trash2}
        fullWidth
        onPress={() => setAsking(true)}
      />
    );
  }
  return (
    <View style={styles.ask} onLayout={scrollToEnd}>
      <AppText variant="footnote" tone="secondary">
        {item.kind === 'note'
          ? 'This removes the note from your hub for good.'
          : 'This removes the photo and what was read in it from your hub for good.'}
      </AppText>
      <View style={styles.buttons}>
        <GlassButton
          label="Keep it"
          onPress={() => setAsking(false)}
          disabled={remove.isPending}
          style={styles.flex}
        />
        <GlassButton
          label="Delete"
          variant="danger"
          loading={remove.isPending}
          onPress={deleteItem}
          style={styles.flex}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ask: {
    gap: spacing.sm,
  },
  buttons: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  flex: {
    flex: 1,
  },
});
