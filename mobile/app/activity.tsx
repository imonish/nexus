import { router } from 'expo-router';
import { ScrollText } from 'lucide-react-native';
import { Fragment } from 'react';
import { StyleSheet, View } from 'react-native';

import { ActivityRow } from '@/components/ActivityRow';
import { RowDivider } from '@/components/ListRow';
import { QueryView } from '@/components/QueryView';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/components/SectionHeader';
import { AppText, EmptyState, GlassButton, GlassCard, SkeletonCard } from '@/components/ui';
import { spacing } from '@/constants/theme';
import type { AuditEntry } from '@/lib/api/types';
import { relativeDayLabel, toISODate } from '@/lib/dates';
import { formatClock } from '@/lib/format';
import { useAuditLogPages } from '@/lib/hooks/queries';
import { useNow } from '@/lib/hooks/useNow';
import { useRefresh } from '@/lib/hooks/useRefresh';

function groupByDay(entries: AuditEntry[], now: Date) {
  const groups: { key: string; label: string; entries: AuditEntry[] }[] = [];
  for (const entry of entries) {
    const at = new Date(entry.at);
    const key = toISODate(at);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.entries.push(entry);
    else groups.push({ key, label: relativeDayLabel(at, now), entries: [entry] });
  }
  return groups;
}

/** Everything done on your devices, newest first: what, where, by whom and when. */
export default function ActivityScreen() {
  const now = useNow();
  const log = useAuditLogPages();
  const { refreshing, onRefresh } = useRefresh(log.refetch);

  return (
    <Screen
      title="Activity"
      subtitle="Every action on your devices"
      onBack={() => router.back()}
      withTabBar={false}
      refreshing={refreshing}
      onRefresh={onRefresh}>
      <QueryView
        query={log}
        errorTitle="Couldn't load the activity log"
        loading={<SkeletonCard lines={6} />}
        isEmpty={(data) => data.pages[0]?.items.length === 0}
        empty={
          <EmptyState
            icon={ScrollText}
            title="No activity yet"
            message="Opened and closed apps, scenes, rings and new devices are all logged here."
          />
        }>
        {(data) => {
          const entries = data.pages.flatMap((page) => page.items);
          return (
            <View>
              {groupByDay(entries, now).map((group, groupIndex) => (
                <View key={group.key}>
                  <SectionHeader title={group.label} first={groupIndex === 0} />
                  <GlassCard padding={0}>
                    {group.entries.map((entry, index) => (
                      <Fragment key={entry.id}>
                        {index > 0 ? <RowDivider /> : null}
                        <ActivityRow entry={entry} when={formatClock(entry.at)} />
                      </Fragment>
                    ))}
                  </GlassCard>
                </View>
              ))}
              <View style={styles.footer}>
                {log.hasNextPage ? (
                  <GlassButton
                    label="Show older"
                    fullWidth
                    loading={log.isFetchingNextPage}
                    onPress={() => void log.fetchNextPage()}
                  />
                ) : (
                  <AppText variant="caption" tone="tertiary" align="center">
                    That’s everything
                  </AppText>
                )}
              </View>
            </View>
          );
        }}
      </QueryView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  footer: {
    marginTop: spacing.lg,
  },
});
