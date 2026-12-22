import { useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { AppWindow, SearchX, Unplug } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useActionFlow } from '@/components/actions/ActionFlowProvider';
import { QueryView } from '@/components/QueryView';
import { SectionHeader } from '@/components/SectionHeader';
import {
  AppText,
  EmptyState,
  GlassButton,
  GlassCard,
  SearchField,
  SegmentedControl,
  Skeleton,
  type Segment,
} from '@/components/ui';
import { colors, spacing } from '@/constants/theme';
import { ApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/api/queryKeys';
import type { Device, ProcessInfo } from '@/lib/api/types';
import { formatCpu, formatMemory, timeAgo } from '@/lib/format';
import {
  filterProcesses,
  friendlyProcessName,
  MAX_PROCESS_ROWS,
  sortProcesses,
  type ProcessSort,
} from '@/lib/processes';

const SORTS: readonly Segment<ProcessSort>[] = [
  { value: 'cpu', label: 'CPU' },
  { value: 'memory', label: 'Memory' },
  { value: 'name', label: 'Name' },
];

const SKELETON_ROWS = [0, 1, 2, 3, 4];

type TaskManagerProps = {
  device: Device;
  processes: UseQueryResult<ProcessInfo[], Error>;
  now: Date;
};

/** The hub answers 409 `device_offline` when the laptop dropped off between updates. */
function isOfflineError(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'device_offline';
}

function withoutPid(pids: ReadonlySet<number>, pid: number): ReadonlySet<number> {
  const next = new Set(pids);
  next.delete(pid);
  return next;
}

/**
 * The laptop's running apps: search, sort, and close. Closing goes through
 * the confirm sheet and the PIN, because it can lose unsaved work.
 */
export function TaskManager({ device, processes, now }: TaskManagerProps) {
  const { run } = useActionFlow();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<ProcessSort>('cpu');
  // Waiting for the hub's first answer (spinner on the button).
  const [askingPid, setAskingPid] = useState<number | null>(null);
  // Confirmed and on their way out ("Closing…").
  const [closingPids, setClosingPids] = useState<ReadonlySet<number>>(() => new Set());

  const offline = !device.online || isOfflineError(processes.error);
  const total = processes.data?.length ?? 0;
  const matches = useMemo(
    () => sortProcesses(filterProcesses(processes.data ?? [], search), sort),
    [processes.data, search, sort],
  );
  const shown = matches.slice(0, MAX_PROCESS_ROWS);

  const close = async (process: ProcessInfo) => {
    const { pid } = process;
    setAskingPid(pid);
    await run(
      device.id,
      // The real process name lets the hub check the PID still belongs to that app.
      { type: 'close_app', params: { pid, name: process.name } },
      {
        confirmLabel: 'Close app',
        destructive: true,
        onStarted: () => setClosingPids((pids) => new Set(pids).add(pid)),
        onSettled: (outcome) => {
          setClosingPids((pids) => withoutPid(pids, pid));
          if (outcome === 'done') {
            // Take the row away now; the background refresh confirms it.
            queryClient.setQueryData<ProcessInfo[]>(queryKeys.processes(device.id), (list) =>
              list?.filter((item) => item.pid !== pid),
            );
          }
        },
      },
    );
    setAskingPid(null);
  };

  return (
    <>
      <SectionHeader
        title="Running apps"
        right={
          !offline && processes.data ? (
            <AppText variant="footnote" tone="tertiary">
              {search.trim() ? `${matches.length} of ${total}` : `${total} open`}
            </AppText>
          ) : undefined
        }
      />
      {offline ? (
        <GlassCard padding={0}>
          <EmptyState
            icon={Unplug}
            title={`${device.name} is offline`}
            message={`Running apps show up here once it's back. Last seen ${timeAgo(device.last_seen, now)}.`}
          />
        </GlassCard>
      ) : (
        <View style={styles.body}>
          <SearchField
            value={search}
            onChangeText={setSearch}
            placeholder="Search apps"
            accessibilityLabel="Search running apps"
          />
          <SegmentedControl
            segments={SORTS}
            value={sort}
            onChange={setSort}
            accessibilityLabel="Sort running apps by"
          />
          <QueryView
            query={processes}
            errorTitle="Couldn't load running apps"
            loading={<ProcessListSkeleton />}
            isEmpty={(list) => list.length === 0}
            empty={
              <GlassCard padding={0}>
                <EmptyState
                  icon={AppWindow}
                  title="Nothing running"
                  message={`No apps are open on ${device.name} right now.`}
                />
              </GlassCard>
            }>
            {() =>
              shown.length === 0 ? (
                <GlassCard padding={0}>
                  <EmptyState
                    icon={SearchX}
                    title="No matches"
                    message={`Nothing running matches “${search.trim()}”.`}
                    actionLabel="Clear search"
                    onAction={() => setSearch('')}
                  />
                </GlassCard>
              ) : (
                <>
                  <GlassCard padding={0} blur={false}>
                    {shown.map((process, index) => (
                      <ProcessRow
                        key={process.pid}
                        process={process}
                        sort={sort}
                        first={index === 0}
                        asking={askingPid === process.pid}
                        closing={closingPids.has(process.pid)}
                        onClose={() => void close(process)}
                      />
                    ))}
                  </GlassCard>
                  {matches.length > shown.length ? (
                    <AppText variant="footnote" tone="secondary" align="center" style={styles.more}>
                      {`Showing ${shown.length} of ${matches.length}. Search by name or PID to find the others.`}
                    </AppText>
                  ) : null}
                </>
              )
            }
          </QueryView>
        </View>
      )}
    </>
  );
}

type ProcessRowProps = {
  process: ProcessInfo;
  sort: ProcessSort;
  first: boolean;
  asking: boolean;
  closing: boolean;
  onClose: () => void;
};

/** "Chrome · 14% CPU · 1.2 GB · PID 4120" with a Close button. The sorted-by value is brighter. */
function ProcessRow({ process, sort, first, asking, closing, onClose }: ProcessRowProps) {
  const name = friendlyProcessName(process.name);
  const cpu = formatCpu(process.cpu_percent);
  const memory = formatMemory(process.mem_mb);

  return (
    <View style={[styles.row, first ? null : styles.divider]}>
      <View
        style={[styles.rowMain, closing ? styles.fading : null]}
        accessible
        accessibilityLabel={`${name}, ${cpu} CPU, ${memory} memory, process ${process.pid}`}>
        <View style={styles.monogram}>
          <AppText variant="subhead" weight="600">
            {name.charAt(0).toUpperCase()}
          </AppText>
        </View>
        <View style={styles.rowText}>
          <AppText variant="callout" weight="600" numberOfLines={1}>
            {name}
          </AppText>
          <AppText variant="footnote" tone="secondary" numberOfLines={1}>
            <AppText variant="footnote" tone={sort === 'cpu' ? 'primary' : 'secondary'}>
              {cpu} CPU
            </AppText>
            {' · '}
            <AppText variant="footnote" tone={sort === 'memory' ? 'primary' : 'secondary'}>
              {memory}
            </AppText>
            <AppText variant="footnote" tone="tertiary">
              {` · PID ${process.pid}`}
            </AppText>
          </AppText>
        </View>
      </View>
      {closing ? (
        <View style={styles.closing} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={colors.textSecondary} />
          <AppText variant="footnote" tone="secondary">
            Closing…
          </AppText>
        </View>
      ) : (
        <GlassButton
          label="Close"
          size="sm"
          blur={false}
          onPress={onClose}
          loading={asking}
          accessibilityLabel={`Close ${name}`}
          accessibilityHint="Asks for your PIN first"
        />
      )}
    </View>
  );
}

function ProcessListSkeleton() {
  return (
    <GlassCard padding={0}>
      {SKELETON_ROWS.map((key) => (
        <View key={key} style={[styles.row, key === 0 ? null : styles.divider]}>
          <View style={styles.rowMain}>
            <Skeleton width={36} height={36} radius={10} />
            <View style={styles.rowText}>
              <Skeleton width="45%" height={14} />
              <Skeleton width="70%" height={10} />
            </View>
          </View>
          <Skeleton width={72} height={32} radius={16} />
        </View>
      ))}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.md,
  },
  more: {
    marginTop: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  fading: {
    opacity: 0.45,
  },
  monogram: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.wash,
  },
  rowText: {
    flex: 1,
    gap: spacing.xxs,
  },
  closing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 40,
  },
});
