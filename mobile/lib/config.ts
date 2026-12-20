/**
 * Build-time settings. Expo copies EXPO_PUBLIC_* variables into the app bundle,
 * so they are visible to anyone with the app: never put secrets here.
 */
export const appConfig = {
  /** EXPO_PUBLIC_USE_MOCK=true runs the whole app on the mock hub (lib/api/mock.ts). */
  useMock: process.env.EXPO_PUBLIC_USE_MOCK === 'true',
  /** Every REST path lives under this prefix on the hub. */
  apiPrefix: '/api/v1',
  requestTimeoutMs: 10_000,
  /** Voice clips and photos are bigger and the hub runs AI on them, so allow longer. */
  uploadTimeoutMs: 60_000,
} as const;
