// NX-604: a report now and then while the app is closed.
//
// Android's WorkManager wakes the task about every 15 minutes at best (Android decides; with
// battery saver it can be much later). The task reads battery and the last known place and
// sends one report over HTTP (POST /agent/report), because no socket is open.
//
// Expo Go cannot run background tasks on Android, so this works only in our own build of the
// app (a development build). In Expo Go, enableBackgroundReports() says so and does nothing.

import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';

import { HubClient } from '@/lib/hub/client';
import { sendPlaceEvents } from '@/lib/places/placeLog';

import { savedConnection } from './connection';
import { sharesLocation } from './locationSharing';
import { lastKnownLocation, readPhoneStatus } from './phoneStatus';

export const REPORT_TASK = 'nexus-phone-report';
const EVERY_MINUTES = 15; // Android's smallest interval

export type BackgroundState = 'on' | 'needs-own-build' | 'not-allowed' | 'web';

export function canRunInBackground(
  os: string = Platform.OS,
  inExpoGo: boolean = isRunningInExpoGo(),
): boolean {
  return os === 'android' && !inExpoGo;
}

// These two packages load their Android native parts as soon as they are imported. Expo Go
// may not have those parts, and a missing one would crash the app at start. So they are
// loaded here, only when we know we run in our own build.
function backgroundModules() {
  /* eslint-disable @typescript-eslint/no-require-imports -- loaded late on purpose, see above */
  return {
    BackgroundTask: require('expo-background-task') as typeof import('expo-background-task'),
    TaskManager: require('expo-task-manager') as typeof import('expo-task-manager'),
  };
}

/** The task itself. Defined at startup (lib/agent/backgroundTask.ts), so Android can run it with the app closed. */
export function defineReportTask(): void {
  if (!canRunInBackground()) return;
  const { BackgroundTask, TaskManager } = backgroundModules();
  TaskManager.defineTask(REPORT_TASK, async () => {
    try {
      const connection = await savedConnection();
      if (!connection) return BackgroundTask.BackgroundTaskResult.Success; // not paired yet
      // With "Allow all the time" (for places, NX-1204) Android would tell us the place even when
      // the owner has switched sharing off, so the switch decides here too.
      const location = sharesLocation() ? await lastKnownLocation() : null;
      const client = new HubClient(connection);
      await client.postReport(await readPhoneStatus(location, true));
      await sendPlaceEvents((event) => client.addPlaceEvent(event)); // what is still waiting
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed; // e.g. hub off: next time
    }
  });
}

/** Ask Android to run the task every ~15 minutes. Safe to call on every start. */
export async function enableBackgroundReports(): Promise<BackgroundState> {
  if (Platform.OS === 'web') return 'web';
  if (!canRunInBackground()) return 'needs-own-build';
  const { BackgroundTask, TaskManager } = backgroundModules();
  const status = await BackgroundTask.getStatusAsync();
  if (status === BackgroundTask.BackgroundTaskStatus.Restricted) return 'not-allowed';
  if (!(await TaskManager.isTaskRegisteredAsync(REPORT_TASK))) {
    await BackgroundTask.registerTaskAsync(REPORT_TASK, { minimumInterval: EVERY_MINUTES });
  }
  return 'on';
}

export async function disableBackgroundReports(): Promise<void> {
  if (!canRunInBackground()) return;
  const { BackgroundTask, TaskManager } = backgroundModules();
  if (await TaskManager.isTaskRegisteredAsync(REPORT_TASK)) {
    await BackgroundTask.unregisterTaskAsync(REPORT_TASK);
  }
}
