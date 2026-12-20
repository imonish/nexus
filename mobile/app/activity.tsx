import { router } from 'expo-router';
import { CircleCheck, CircleDashed, CircleX, ScrollText } from 'lucide-react-native';
import { Fragment } from 'react';
import { StyleSheet, View } from 'react-native';

import { ListRow, RowDivider } from '@/components/ListRow';
import { QueryView } from '@/components/QueryView';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/components/SectionHeader';
import { AppText, EmptyState, GlassButton, GlassCard, SkeletonCard } from '@/components/ui';
import { spacing, type Tone } from '@/constants/theme';
import type { ActionStatus, AuditEntry } from '@/lib/api/types';
import { relativeDayLabel, toISODate } from '@/lib/dates';
import { formatClock } from '@/lib/format';
import { useAuditLogPages } from '@/lib/hooks/queries';
import { useNow } from '@/lib/hooks/useNow';
import { useRefresh } from '@/lib/hooks/useRefresh';

const STATUS_LOOK: Record<ActionStatus, { icon: typeof CircleCheck; tone: Tone; label: string }> = {
  done: { icon: CircleCheck, tone: 'accent', label: 'Done' },
  failed: { icon: CircleX, tone: 'danger', label: 'Failed' },
  running: { icon: CircleDashed, tone: 'warning', label: 'Running' },
  needs_confirmation: { icon: CircleDashed, tone: 'warning', label: 'Waiting' },
  queued: { icon: CircleDashed, tone: 'neutral', label: 'Queued' },
};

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

/** Everything done on your devices, newest first: what, where, who (you, the assistant, a routine). */
export default function ActivityScreen() {
  const now = useNow();
  const log = useAuditLogPages();
  const { refreshing, onRefresh } = useRefresh(log.refetch);

  return (
    <Screen
      demoFeature="activity"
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
            message="Scenes, app closes, locks and shutdowns are all logged here."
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
                    {group.entries.map((entry, index) => {
                      const look = STATUS_LOOK[entry.status];
                      return (
                        <Fragment key={entry.id}>
                          {index > 0 ? <RowDivider /> : null}
                          <ListRow
                            icon={look.icon}
                            iconTone={look.tone}
                            title={entry.action}
                            subtitle={`${entry.device_name} · ${entry.by} · ${formatClock(entry.at)}`}
                            right={
                              entry.status !== 'done' ? (
                                <AppText variant="caption" tone="secondary">
                                  {look.label}
                                </AppText>
                              ) : undefined
                            }
                          />
                        </Fragment>
                      );
                    })}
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
