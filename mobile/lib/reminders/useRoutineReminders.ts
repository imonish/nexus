import { useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useEffectEvent, useRef } from 'react';

import { useToast } from '@/components/ui';
import { toUserMessage } from '@/lib/api/errors';
import { queryKeys } from '@/lib/api/queryKeys';
import { toISODate } from '@/lib/dates';
import { useRoutines } from '@/lib/hooks/queries';
import { useApi } from '@/lib/hooks/useApi';

import { ANSWER_NO, ANSWER_YES, syncReminders, useReminders, type ReminderData } from './reminders';

/**
 * Keeps the phone's scheduled reminders in step with the hub's routines, and
 * handles taps on them: Done / Skip answers today's check-in, a plain tap
 * opens Life. Runs once, in the root layout, while the app is paired.
 */
export function useRoutineReminders(): void {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const enabled = useReminders((state) => state.enabled);
  const routines = useRoutines();
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);

  // Reschedule whenever the routines or the switch change.
  useEffect(() => {
    if (enabled && !routines.data) return;
    syncReminders(routines.data ?? [], enabled).catch(() => {
      // Scheduling is best effort; the Life tab still shows every routine.
    });
  }, [enabled, routines.data]);

  const answer = useEffectEvent(async (routineId: string, value: 'yes' | 'no') => {
    try {
      const today = toISODate(new Date());
      const checkins = await api.getCheckins(today);
      const checkin = checkins.find((entry) => entry.routine_id === routineId);
      if (!checkin) {
        toast.show({ tone: 'info', message: 'There is no check-in for that routine today.' });
        return;
      }
      await api.answerCheckin(checkin.id, value);
      void queryClient.invalidateQueries({ queryKey: queryKeys.allCheckins() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allReports() });
      toast.show({
        tone: 'success',
        message: value === 'yes' ? 'Marked as done.' : 'Marked as skipped.',
      });
    } catch (error) {
      toast.show({ tone: 'error', message: toUserMessage(error) });
    }
  });

  const onResponse = useEffectEvent((latest: Notifications.NotificationResponse) => {
    const id = `${latest.notification.request.identifier}:${latest.notification.date}:${latest.actionIdentifier}`;
    if (handled.current === id) return;
    handled.current = id;
    const data = latest.notification.request.content.data as Partial<ReminderData> | undefined;
    if (data?.kind !== 'routine' || !data.routineId) return;
    if (latest.actionIdentifier === ANSWER_YES) void answer(data.routineId, 'yes');
    else if (latest.actionIdentifier === ANSWER_NO) void answer(data.routineId, 'no');
    else router.navigate('/life');
    void Notifications.clearLastNotificationResponseAsync().catch(() => {});
  });

  useEffect(() => {
    if (response) onResponse(response);
  }, [response]);
}
