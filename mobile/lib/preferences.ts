import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Tiny synchronous key-value store for app preferences (theme, location
 * sharing). Not for secrets: those use `lib/security/secureStorage.ts`.
 * SecureStore is used on phones only because it is already installed and can
 * read synchronously; the web uses localStorage.
 */
export function readPreference(key: string): string | null {
  try {
    return Platform.OS === 'web'
      ? (globalThis.localStorage?.getItem(key) ?? null)
      : SecureStore.getItem(key);
  } catch {
    return null;
  }
}

export function writePreference(key: string, value: string): void {
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, value);
    else SecureStore.setItem(key, value);
  } catch {
    // A preference that fails to save just falls back to its default next time.
  }
}
