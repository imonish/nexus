// NX-604: a report now and then while the app is closed.
//
// Android's WorkManager wakes the task about every 15 minutes at best (Android decides; with
// battery saver it can be much later). The task reads battery and the last known place and
// sends one report over HTTP (POST /agent/report), because no socket is open.
//
// Expo Go cannot run background tasks on Android, so this works only in our own build of the
// app (a development build). In Expo Go, enableBackgroundReports() says so and does nothing.

import { isRunningInExpoGo } from 'expo';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { HubClient } from './api';
import { lastKnownLocation, readPhoneStatus } from './phoneStatus';
import { loadConnection } from './storage';

export const REPORT_TASK = 'nexus-phone-report';
const EVERY_MINUTES = 15; // Android's smallest interval

export type BackgroundState = 'on' | 'needs-own-build' | 'not-allowed' | 'web';

export function canRunInBackground(): boolean {
  return Platform.OS === 'android' && !isRunningInExpoGo();
}

/** The task itself. Defined at startup (index.ts), so Android can run it with the app closed. */
export function defineReportTask(): void {
  if (!canRunInBackground()) return;
  TaskManager.defineTask(REPORT_TASK, async () => {
    try {
      const connection = await loadConnection();
      if (!connection) return BackgroundTask.BackgroundTaskResult.Success; // not paired yet
      const report = await readPhoneStatus(await lastKnownLocation(), true);
      await new HubClient(connection).postReport(report);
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
  const status = await BackgroundTask.getStatusAsync();
  if (status === BackgroundTask.BackgroundTaskStatus.Restricted) return 'not-allowed';
  if (!(await TaskManager.isTaskRegisteredAsync(REPORT_TASK))) {
    await BackgroundTask.registerTaskAsync(REPORT_TASK, { minimumInterval: EVERY_MINUTES });
  }
  return 'on';
}

export async function disableBackgroundReports(): Promise<void> {
  if (canRunInBackground() && (await TaskManager.isTaskRegisteredAsync(REPORT_TASK))) {
    await BackgroundTask.unregisterTaskAsync(REPORT_TASK);
  }
}
