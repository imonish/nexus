import { Plus, SearchX, ShoppingBasket } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AddToBasketSheet } from '@/components/basket/AddToBasketSheet';
import { BasketItemRow } from '@/components/basket/BasketItemRow';
import { BasketItemSheet } from '@/components/basket/BasketItemSheet';
import { BasketTotals } from '@/components/basket/BasketTotals';
import { WaitingPhotos } from '@/components/basket/WaitingPhotos';
import { QueryView } from '@/components/QueryView';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/components/SectionHeader';
import {
  AppText,
  EmptyState,
  RoundGlassButton,
  SearchField,
  SegmentedControl,
  SkeletonCard,
  type Segment,
} from '@/components/ui';
import { colors, spacing } from '@/constants/theme';
import type { BasketItem, BasketRange } from '@/lib/api/types';
import { relativeDayLabel, toISODate } from '@/lib/dates';
import { useBasket, useNoteSearch } from '@/lib/hooks/queries';
import { useDebouncedValue } from '@/lib/hooks/useDebouncedValue';
import { useNow } from '@/lib/hooks/useNow';
import { useRefresh } from '@/lib/hooks/useRefresh';

const RANGES: readonly Segment<BasketRange>[] = [
  { value: 'day', label: 'Today' },
  { value: 'week', label: 'This week' },
];

/** Items arrive newest first; group them under "Today", "Yesterday", "Wed 17 Dec"… */
function groupByDay(items: BasketItem[], now: Date) {
  const groups: { key: string; label: string; items: BasketItem[] }[] = [];
  for (const item of items) {
    const created = new Date(item.created_at);
    const key = toISODate(created);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(item);
    else groups.push({ key, label: relativeDayLabel(created, now), items: [item] });
  }
  return groups;
}

export default function BasketScreen() {
  const now = useNow();
  const [range, setRange] = useState<BasketRange>('day');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [openItem, setOpenItem] = useState<BasketItem | null>(null);
  const basket = useBasket(range, toISODate(now));
  const query = useDebouncedValue(search);
  const searching = search.trim().length >= 2;
  const { refreshing, onRefresh } = useRefresh(basket.refetch);

  // Keep the open sheet in step with live updates (e.g. a photo finishing processing).
  const liveOpenItem = openItem
    ? (basket.data?.find((item) => item.id === openItem.id) ?? openItem)
    : null;

  return (
    <Screen
      title="Basket"
      subtitle="Meals, receipts and notes"
      refreshing={refreshing}
      onRefresh={onRefresh}
      headerRight={
        <RoundGlassButton
          icon={Plus}
          size={44}
          tone="accent"
          accessibilityLabel="Add to basket"
          accessibilityHint="Add a meal photo, a receipt or a note"
          onPress={() => setAdding(true)}
        />
      }>
      <SearchField
        value={search}
        onChangeText={setSearch}
        placeholder="Search your notes"
        accessibilityLabel="Search your notes"
        returnKeyType="search"
      />

      {searching ? (
        <NoteResults query={query} onOpen={setOpenItem} />
      ) : (
        <>
          <View style={styles.segment}>
            <SegmentedControl
              segments={RANGES}
              value={range}
              onChange={setRange}
              accessibilityLabel="Time range"
            />
          </View>
          <QueryView
            query={basket}
            errorTitle="Couldn't load your basket"
            loading={
              <View style={styles.list}>
                <SkeletonCard lines={1} />
                <SkeletonCard lines={2} />
                <SkeletonCard lines={2} />
              </View>
            }
            isEmpty={(items) => items.length === 0}
            empty={
              <EmptyState
                icon={ShoppingBasket}
                title={range === 'day' ? 'Nothing in today’s basket' : 'Nothing this week yet'}
                message="Add a meal photo, a receipt or a quick note and the hub will sort it out."
                actionLabel="Add something"
                onAction={() => setAdding(true)}
              />
            }>
            {(items) => (
              <View>
                <View style={styles.list}>
                  <BasketTotals items={items} />
                  <WaitingPhotos count={items.filter((item) => item.status === 'pending').length} />
                </View>
                {groupByDay(items, now).map((group) => (
                  <View key={group.key}>
                    <SectionHeader title={group.label} />
                    <View style={styles.list}>
                      {group.items.map((item) => (
                        <BasketItemRow
                          key={item.id}
                          item={item}
                          onPress={() => setOpenItem(item)}
                        />
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </QueryView>
        </>
      )}

      <AddToBasketSheet visible={adding} onClose={() => setAdding(false)} />
      <BasketItemSheet item={liveOpenItem} onClose={() => setOpenItem(null)} />
    </Screen>
  );
}

/** Notes ranked by meaning. The match % is the hub's similarity score. */
function NoteResults({ query, onOpen }: { query: string; onOpen: (item: BasketItem) => void }) {
  const results = useNoteSearch(query);
  return (
    <View style={styles.results}>
      <View style={styles.resultsHeader}>
        <SectionHeader title={`Notes matching “${query.trim()}”`} first />
        {results.isFetching ? (
          <ActivityIndicator size="small" color={colors.textSecondary} />
        ) : null}
      </View>
      <QueryView
        query={results}
        errorTitle="Couldn't search your notes"
        loading={
          <View style={styles.list}>
            <SkeletonCard lines={1} />
            <SkeletonCard lines={1} />
          </View>
        }
        isEmpty={(hits) => hits.length === 0}
        empty={
          <EmptyState
            icon={SearchX}
            title="No matching notes"
            message="Try other words. Search looks at meaning, so “car repair” can find “service the bike”."
          />
        }>
        {(hits) => (
          <View style={styles.list}>
            {hits.map((hit) => (
              <BasketItemRow
                key={hit.item.id}
                item={hit.item}
                note={`${Math.round(hit.score * 100)}% match`}
                onPress={() => onOpen(hit.item)}
              />
            ))}
            <AppText variant="caption" tone="tertiary" align="center">
              Best matches first
            </AppText>
          </View>
        )}
      </QueryView>
    </View>
  );
}

const styles = StyleSheet.create({
  segment: {
    marginTop: spacing.md,
    marginBottom: spacing.lg,
  },
  list: {
    gap: spacing.md,
  },
  results: {
    marginTop: spacing.sm,
  },
  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
