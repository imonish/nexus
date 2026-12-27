import * as Notifications from 'expo-notifications';

import type { Routine } from '@/lib/api/types';
import { syncReminders } from '@/lib/reminders/reminders';

jest.mock('@/lib/preferences', () => ({ readPreference: () => null, writePreference: jest.fn() }));
jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  SchedulableTriggerInputTypes: { WEEKLY: 'weekly' },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  setNotificationCategoryAsync: jest.fn(async () => null),
  getAllScheduledNotificationsAsync: jest.fn(async () => [
    { identifier: 'old', content: { data: { kind: 'routine', routineId: 'gone' } } },
    { identifier: 'other', content: { data: {} } },
  ]),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  scheduleNotificationAsync: jest.fn(async () => 'new'),
}));

const walk: Routine = { id: 'r1', title: 'Walk', time: '18:40', days: [0, 3], ask_checkin: true };
const schedule = jest.mocked(Notifications.scheduleNotificationAsync);
const cancel = jest.mocked(Notifications.cancelScheduledNotificationAsync);

describe('routine reminders', () => {
  beforeEach(() => jest.clearAllMocks());

  it('rings on each chosen day, at the exact time', async () => {
    await syncReminders([walk], true);
    const triggers = schedule.mock.calls.map(([request]) => request.trigger);
    expect(triggers).toEqual([
      expect.objectContaining({ weekday: 1, hour: 18, minute: 40, delivery: 'alarmClock' }),
      expect.objectContaining({ weekday: 4, hour: 18, minute: 40, delivery: 'alarmClock' }),
    ]);
  });

  it('takes away only its own old reminders, also when they are switched off', async () => {
    await syncReminders([walk], false);
    expect(cancel.mock.calls).toEqual([['old']]);
    expect(schedule).not.toHaveBeenCalled();
  });
});
