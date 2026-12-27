import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { create } from 'zustand';

import type { Routine } from '@/lib/api/types';
import { readPreference, writePreference } from '@/lib/preferences';

/**
 * Routine reminders are LOCAL notifications: the phone schedules them itself
 * (weekly, on each chosen day), so they fire even with no network and the
 * hub down. Push from the hub (for "ring a closed app") would need a push
 * service and a development build; local reminders work in Expo Go.
 */

const PREF_KEY = 'nexus.reminders';
const CHANNEL_ID = 'routines';
export const CHECKIN_CATEGORY = 'checkin';
export const ANSWER_YES = 'answer_yes';
export const ANSWER_NO = 'answer_no';

/** What every reminder carries, so a tap or a Done / Skip button knows which routine it was. */
export type ReminderData = { kind: 'routine'; routineId: string };

export const remindersSupported = Platform.OS !== 'web';

// Show reminders as a banner even when Nexus is open.
if (remindersSupported) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

let prepared = false;
async function prepare(): Promise<void> {
  if (prepared || !remindersSupported) return;
  prepared = true;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Routine reminders',
      // It exists; the lint plugin cannot read how expo-notifications exports this enum.
      // eslint-disable-next-line import/namespace
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: '#FFB45E',
    });
  }
  // "Done" / "Skip" buttons right on the notification for routines that ask for a check-in.
  await Notifications.setNotificationCategoryAsync(CHECKIN_CATEGORY, [
    { identifier: ANSWER_YES, buttonTitle: 'Done', options: { opensAppToForeground: true } },
    { identifier: ANSWER_NO, buttonTitle: 'Skip', options: { opensAppToForeground: true } },
  ]);
}

/**
 * Makes the scheduled reminders match the routines exactly: cancels the old
 * ones, then schedules one weekly reminder per routine per chosen day.
 * Safe to call as often as the routine list changes.
 */
export async function syncReminders(routines: Routine[], enabled: boolean): Promise<void> {
  if (!remindersSupported) return;
  await prepare();
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((entry) => (entry.content.data as Partial<ReminderData>)?.kind === 'routine')
      .map((entry) => Notifications.cancelScheduledNotificationAsync(entry.identifier)),
  );
  if (!enabled) return;

  for (const routine of routines) {
    const [hour, minute] = routine.time.split(':').map(Number);
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) continue;
    const data: ReminderData = { kind: 'routine', routineId: routine.id };
    for (const day of routine.days) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: routine.title,
          body: routine.ask_checkin ? 'Did you do it? Tap Done or Skip.' : `It's ${routine.time}.`,
          data,
          categoryIdentifier: routine.ask_checkin ? CHECKIN_CATEGORY : undefined,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
          channelId: CHANNEL_ID,
          weekday: day + 1, // The API counts 1 = Sunday; routines use 0 = Sunday.
          hour,
          minute,
          // Some phones (OnePlus) ring other alarms up to an hour late, to save battery.
          delivery: 'alarmClock',
        },
      });
    }
  }
}

type RemindersState = {
  enabled: boolean;
  busy: boolean;
  /** Turns reminders on (asking for permission). Resolves false if the user said no. */
  turnOn: () => Promise<boolean>;
  turnOff: () => Promise<void>;
};

export const useReminders = create<RemindersState>()((set) => ({
  enabled: remindersSupported && readPreference(PREF_KEY) === 'on',
  busy: false,
  turnOn: async () => {
    set({ busy: true });
    try {
      const current = await Notifications.getPermissionsAsync();
      const granted = current.granted || (await Notifications.requestPermissionsAsync()).granted;
      if (!granted) return false;
      writePreference(PREF_KEY, 'on');
      set({ enabled: true });
      return true;
    } catch {
      return false;
    } finally {
      set({ busy: false });
    }
  },
  turnOff: async () => {
    writePreference(PREF_KEY, 'off');
    set({ enabled: false });
  },
}));
