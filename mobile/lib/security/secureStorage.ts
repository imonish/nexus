import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * The only place the app saves anything between launches.
 * - Android: encrypted with a key that lives in the Android Keystore.
 * - iOS: stored in the Keychain.
 * The web preview has no secure storage, so there the values live in memory
 * only and vanish on reload, instead of being written to localStorage.
 */
export const storageKeys = {
  token: 'nexus.token',
  hubUrl: 'nexus.hub_url',
  deviceId: 'nexus.device_id',
  demoMode: 'nexus.demo_mode',
  pinHash: 'nexus.pin_hash',
  pinSalt: 'nexus.pin_salt',
  pinFailures: 'nexus.pin_failures',
  pinLockedUntil: 'nexus.pin_locked_until',
  pinLockouts: 'nexus.pin_lockouts',
} as const;

export type StorageKey = (typeof storageKeys)[keyof typeof storageKeys];

/**
 * The phone agent (step F4) reads the token from a background task, which can
 * run while the phone is locked: "after first unlock" allows that. "This device
 * only" keeps the values out of iCloud backups and phone-to-phone transfers.
 * Android ignores this option.
 */
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

const isWeb = Platform.OS === 'web';
const memory = new Map<StorageKey, string>();

/** Never throws: a value that can't be read (rare Keystore problems) counts as missing. */
export async function readSecure(key: StorageKey): Promise<string | null> {
  if (isWeb) return memory.get(key) ?? null;
  try {
    return await SecureStore.getItemAsync(key, options);
  } catch {
    return null;
  }
}

export async function writeSecure(key: StorageKey, value: string): Promise<void> {
  if (isWeb) {
    memory.set(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value, options);
}

export async function deleteSecure(key: StorageKey): Promise<void> {
  if (isWeb) {
    memory.delete(key);
    return;
  }
  await SecureStore.deleteItemAsync(key, options);
}
