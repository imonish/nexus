// Saved settings: the hub connection and the PIN's hash.
// On the phone they go in SecureStore (Android Keystore, encrypted). The web preview has no
// secure store, so it uses localStorage: fine for testing on the Legion, not for real use.

import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { Connection } from './types';

const CONNECTION_KEY = 'nexus.connection';
const PIN_KEY = 'nexus.pin';

export interface StoredPin {
  salt: string;
  hash: string;
}

async function read(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null;
  return SecureStore.getItemAsync(key);
}

async function write(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, value);
  else await SecureStore.setItemAsync(key, value);
}

async function remove(key: string): Promise<void> {
  if (Platform.OS === 'web') globalThis.localStorage?.removeItem(key);
  else await SecureStore.deleteItemAsync(key);
}

async function readJson<T>(key: string): Promise<T | null> {
  const text = await read(key);
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null; // damaged: treat as not set
  }
}

export const loadConnection = () => readJson<Connection>(CONNECTION_KEY);
export const saveConnection = (c: Connection) => write(CONNECTION_KEY, JSON.stringify(c));
export const loadPin = () => readJson<StoredPin>(PIN_KEY);
export const savePin = (p: StoredPin) => write(PIN_KEY, JSON.stringify(p));

/** "Forget this hub": removes the token and the PIN. */
export async function forgetAll(): Promise<void> {
  await remove(CONNECTION_KEY);
  await remove(PIN_KEY);
}
