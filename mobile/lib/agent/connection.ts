import type { Connection } from '@/lib/hub/types';
import { readSecure, storageKeys } from '@/lib/security/secureStorage';

/** The saved pairing, read straight from secure storage: in a background task no screen runs. */
export async function savedConnection(): Promise<Connection | null> {
  const [hubUrl, deviceId, token] = await Promise.all([
    readSecure(storageKeys.hubUrl),
    readSecure(storageKeys.deviceId),
    readSecure(storageKeys.token),
  ]);
  return hubUrl && deviceId && token ? { hubUrl, deviceId, token } : null;
}
