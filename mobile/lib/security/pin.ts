import * as Crypto from 'expo-crypto';

import { deleteSecure, readSecure, storageKeys, writeSecure } from './secureStorage';

/**
 * The 4-digit PIN that confirms risky actions (closing apps, shutting down…).
 *
 * The PIN itself is never stored. We keep a salted SHA-256 hash in secure
 * storage and compare hashes. A 4-digit PIN has only 10,000 options, so the
 * hash alone can't stop a brute-force attack. The real protection is that the
 * hash sits in the Keystore/Keychain, and that wrong guesses are limited: after
 * 5 wrong tries the PIN locks for 30 seconds, after the next 5 for a minute, and
 * so on up to an hour. The lock survives app restarts. Trying every PIN would
 * take about 80 days (it was 17 hours while each lock lasted 30 seconds).
 */
export const PIN_LENGTH = 4;
export const MAX_PIN_ATTEMPTS = 5;
export const PIN_LOCKOUT_MS = 30_000;
export const PIN_LOCKOUT_MAX_MS = 60 * 60_000;

/** How long the next lock lasts, after this many locks without one right PIN in between. */
export function lockoutMs(locksBefore: number): number {
  return Math.min(PIN_LOCKOUT_MS * 2 ** locksBefore, PIN_LOCKOUT_MAX_MS);
}

export type PinCheck =
  | { ok: true }
  | { ok: false; reason: 'wrong'; attemptsLeft: number }
  | { ok: false; reason: 'locked'; retryInMs: number };

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hashPin(pin: string, salt: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
}

/** Compares in constant time, so the time taken doesn't hint at how many characters matched. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return difference === 0;
}

export function isValidPin(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin);
}

/** Repeats (0000, 7777) and straight runs (1234, 9876) are the first guesses anyone tries. */
export function isEasyToGuess(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;
  const digits = [...pin].map(Number);
  const steps = digits.slice(1).map((digit, index) => digit - digits[index]);
  return steps.every((step) => step === 1) || steps.every((step) => step === -1);
}

export async function savePin(pin: string): Promise<void> {
  if (!isValidPin(pin)) throw new Error('A PIN has exactly 4 digits.');
  const salt = toHex(Crypto.getRandomBytes(16));
  const hash = await hashPin(pin, salt);
  await writeSecure(storageKeys.pinSalt, salt);
  await writeSecure(storageKeys.pinHash, hash);
  await deleteSecure(storageKeys.pinFailures);
  await deleteSecure(storageKeys.pinLockedUntil);
  await deleteSecure(storageKeys.pinLockouts);
}

export async function hasSavedPin(): Promise<boolean> {
  return (await readSecure(storageKeys.pinHash)) !== null;
}

/** How much longer the PIN pad stays locked after too many wrong tries (0 if it isn't). */
export async function pinLockRemainingMs(): Promise<number> {
  const lockedUntil = Number(await readSecure(storageKeys.pinLockedUntil)) || 0;
  return Math.max(0, lockedUntil - Date.now());
}

export async function verifyPin(pin: string): Promise<PinCheck> {
  const now = Date.now();
  const lockedForMs = await pinLockRemainingMs();
  if (lockedForMs > 0) return { ok: false, reason: 'locked', retryInMs: lockedForMs };

  const [salt, expected] = await Promise.all([
    readSecure(storageKeys.pinSalt),
    readSecure(storageKeys.pinHash),
  ]);
  if (salt && expected && isValidPin(pin) && sameText(await hashPin(pin, salt), expected)) {
    await deleteSecure(storageKeys.pinFailures);
    await deleteSecure(storageKeys.pinLockouts);
    return { ok: true };
  }

  const failures = (Number(await readSecure(storageKeys.pinFailures)) || 0) + 1;
  if (failures >= MAX_PIN_ATTEMPTS) {
    const locksBefore = Number(await readSecure(storageKeys.pinLockouts)) || 0;
    const waitMs = lockoutMs(locksBefore);
    await writeSecure(storageKeys.pinLockedUntil, String(now + waitMs));
    await writeSecure(storageKeys.pinLockouts, String(locksBefore + 1));
    await deleteSecure(storageKeys.pinFailures);
    return { ok: false, reason: 'locked', retryInMs: waitMs };
  }
  await writeSecure(storageKeys.pinFailures, String(failures));
  return { ok: false, reason: 'wrong', attemptsLeft: MAX_PIN_ATTEMPTS - failures };
}

export async function clearPin(): Promise<void> {
  await Promise.all([
    deleteSecure(storageKeys.pinHash),
    deleteSecure(storageKeys.pinSalt),
    deleteSecure(storageKeys.pinFailures),
    deleteSecure(storageKeys.pinLockedUntil),
    deleteSecure(storageKeys.pinLockouts),
  ]);
}
