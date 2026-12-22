// The PIN's lock (lib/security/pin.ts): it survives restarts and grows with every 5 wrong tries.

import {
  hasSavedPin,
  lockoutMs,
  MAX_PIN_ATTEMPTS,
  PIN_LOCKOUT_MAX_MS,
  pinLockRemainingMs,
  savePin,
  verifyPin,
} from '@/lib/security/pin';
import { formatWait } from '@/lib/format';

const mockStored = new Map<string, string>();
jest.mock('@/lib/security/secureStorage', () => ({
  storageKeys: {
    pinHash: 'hash',
    pinSalt: 'salt',
    pinFailures: 'failures',
    pinLockedUntil: 'until',
    pinLockouts: 'lockouts',
  },
  readSecure: async (key: string) => mockStored.get(key) ?? null,
  writeSecure: async (key: string, value: string) => void mockStored.set(key, value),
  deleteSecure: async (key: string) => void mockStored.delete(key),
}));
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  getRandomBytes: (size: number) => new Uint8Array(size).fill(7),
  digestStringAsync: async (_algorithm: string, text: string) => `hash of ${text}`,
}));

const MINUTE = 60_000;

async function lockIt() {
  for (let i = 1; i < MAX_PIN_ATTEMPTS; i += 1) {
    expect(await verifyPin('0000')).toEqual({
      ok: false,
      reason: 'wrong',
      attemptsLeft: MAX_PIN_ATTEMPTS - i,
    });
  }
  return verifyPin('0000');
}

describe('the PIN lock', () => {
  beforeEach(async () => {
    jest.useFakeTimers({ now: 0 });
    mockStored.clear();
    await savePin('2580');
  });
  afterEach(() => jest.useRealTimers());

  it('locks longer every time, and even the right PIN has to wait', async () => {
    for (const wait of [MINUTE / 2, MINUTE, 2 * MINUTE]) {
      expect(await lockIt()).toEqual({ ok: false, reason: 'locked', retryInMs: wait });
      expect(await verifyPin('2580')).toMatchObject({ reason: 'locked' });
      expect(await pinLockRemainingMs()).toBe(wait);
      jest.setSystemTime(Date.now() + wait);
    }
  });

  it('starts from 30 s again after the right PIN', async () => {
    await lockIt();
    jest.setSystemTime(MINUTE);
    expect(await verifyPin('2580')).toEqual({ ok: true });
    expect(await lockIt()).toMatchObject({ retryInMs: MINUTE / 2 });
  });

  it('never locks for more than an hour', () => {
    expect(lockoutMs(6)).toBe(32 * MINUTE);
    expect(lockoutMs(7)).toBe(PIN_LOCKOUT_MAX_MS);
    expect(lockoutMs(5_000)).toBe(PIN_LOCKOUT_MAX_MS);
  });

  it('keeps a hash, not the PIN', async () => {
    expect(await hasSavedPin()).toBe(true);
    expect([...mockStored.values()]).not.toContain('2580');
  });

  it('says the wait in words', () => {
    expect([30, 90, 91, 3600].map(formatWait)).toEqual(['30 s', '90 s', '2 min', '60 min']);
  });
});
