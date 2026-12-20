// NX-604: background reports run only in our own Android build, and the app must still start
// in Expo Go, where the background native parts may be missing.
// require() on purpose: each test loads the module fresh, after its mocks.
/* eslint-disable @typescript-eslint/no-require-imports */

describe('background reports', () => {
  afterEach(() => {
    jest.resetModules();
  });

  it('runs only on Android, outside Expo Go', () => {
    const { canRunInBackground } = require('@/lib/agent/reportTask');
    expect(canRunInBackground('android', false)).toBe(true);
    expect(canRunInBackground('android', true)).toBe(false);
    expect(canRunInBackground('ios', false)).toBe(false);
    expect(canRunInBackground('web', false)).toBe(false);
  });

  it('starts even when the background native parts are missing (as in Expo Go)', async () => {
    const missing = () => {
      throw new Error("Cannot find native module 'ExpoTaskManager'");
    };
    jest.doMock('expo-task-manager', missing);
    jest.doMock('expo-background-task', missing);

    // Importing must not touch them; only our own build loads them.
    const background = require('@/lib/agent/reportTask');
    expect(() => background.defineReportTask()).not.toThrow();
    await expect(background.enableBackgroundReports()).resolves.toBe('needs-own-build');
    await expect(background.disableBackgroundReports()).resolves.toBeUndefined();
  });
});
