import { createHash } from 'node:crypto';

import { LOCK_MS, makePin, MAX_TRIES, PinGuard, pinMatches, type Digest } from '../pin';

// The phone's own crypto module is native, so the test uses Node's instead.
jest.mock('expo-crypto', () => ({
  getRandomBytes: (n: number) => new Uint8Array(require('node:crypto').randomBytes(n)),
  digestStringAsync: jest.fn(),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));

const sha256: Digest = async (text) => createHash('sha256').update(text).digest('hex');

describe('stored PIN', () => {
  it('keeps a salted hash, never the PIN', async () => {
    const stored = await makePin('4821', sha256);

    expect(JSON.stringify(stored)).not.toContain('4821');
    expect(stored.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(await pinMatches('4821', stored, sha256)).toBe(true);
    expect(await pinMatches('4822', stored, sha256)).toBe(false);
  });

  it('gives the same PIN a different hash each time', async () => {
    const a = await makePin('4821', sha256);
    const b = await makePin('4821', sha256);

    expect(a.hash).not.toBe(b.hash);
  });
});

describe('wrong tries', () => {
  it(`locks for 30 s after ${MAX_TRIES} wrong PINs`, () => {
    let now = 1_000;
    const guard = new PinGuard(() => now);
    for (let i = 0; i < MAX_TRIES - 1; i++) guard.record(false);
    expect(guard.waitMs()).toBe(0);
    expect(guard.triesLeft).toBe(1);

    guard.record(false);
    expect(guard.waitMs()).toBe(LOCK_MS);

    now += LOCK_MS;
    expect(guard.waitMs()).toBe(0);
    expect(guard.triesLeft).toBe(MAX_TRIES);
  });

  it('a right PIN resets the count', () => {
    const guard = new PinGuard(() => 0);
    guard.record(false);
    guard.record(false);
    guard.record(true);

    expect(guard.triesLeft).toBe(MAX_TRIES);
  });
});
