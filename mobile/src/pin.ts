// NX-504: the PIN asked before any control action (close a process, open an app).
//
// Only a salted SHA-256 hash of the PIN is saved, never the PIN. After 5 wrong tries the PIN
// is locked for 30 s, so nobody can try all 10,000 four-digit PINs quickly.
// The PIN protects the app if someone picks up the unlocked phone; the hub's own
// confirmation step (NX-403) protects against mis-taps.

import * as Crypto from 'expo-crypto';

import type { StoredPin } from './storage';

export const MAX_TRIES = 5;
export const LOCK_MS = 30_000;

export type Digest = (text: string) => Promise<string>;

const sha256: Digest = (text) =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text);

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function makePin(pin: string, digest: Digest = sha256): Promise<StoredPin> {
  const salt = toHex(Crypto.getRandomBytes(16));
  return { salt, hash: await digest(`${salt}:${pin}`) };
}

export async function pinMatches(
  pin: string,
  stored: StoredPin,
  digest: Digest = sha256,
): Promise<boolean> {
  return (await digest(`${stored.salt}:${pin}`)) === stored.hash;
}

/** Counts wrong tries and locks for LOCK_MS after MAX_TRIES. Kept in memory only. */
export class PinGuard {
  private wrong = 0;
  private lockedUntil = 0;

  constructor(private readonly now: () => number = Date.now) {}

  /** Milliseconds until the next try is allowed; 0 when it is allowed now. */
  waitMs(): number {
    return Math.max(0, this.lockedUntil - this.now());
  }

  record(correct: boolean): void {
    if (correct) {
      this.wrong = 0;
      return;
    }
    this.wrong += 1;
    if (this.wrong >= MAX_TRIES) {
      this.wrong = 0;
      this.lockedUntil = this.now() + LOCK_MS;
    }
  }

  get triesLeft(): number {
    return MAX_TRIES - this.wrong;
  }
}
