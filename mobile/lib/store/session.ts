import { create } from 'zustand';

import type { ApiMode } from '@/lib/api/client';
import { appConfig } from '@/lib/config';
import { readPreference, writePreference } from '@/lib/preferences';
import { queryClient } from '@/lib/queryClient';
import { clearPin, hasSavedPin, savePin } from '@/lib/security/pin';
import { deleteSecure, readSecure, storageKeys, writeSecure } from '@/lib/security/secureStorage';

/**
 * The pairing token never goes into React state, so no screen can render or
 * log it by accident. It is saved in secure storage, and this in-memory copy is
 * only used to build requests.
 */
let token: string | null = null;

export function getToken(): Promise<string | null> {
  return Promise.resolve(token);
}

type SessionState = {
  /** False until the saved session has been read at start-up (the splash screen stays up). */
  hydrated: boolean;
  /** e.g. http://legion.tailnet-name.ts.net:8000. Null before pairing and in demo mode. */
  hubUrl: string | null;
  /** The id the hub gave this phone when it paired. */
  deviceId: string | null;
  /** A pairing token is saved. */
  paired: boolean;
  /** The user chose "Use demo mode" instead of pairing. */
  demoMode: boolean;
  /** A PIN hash is saved. */
  hasPin: boolean;
  /**
   * Paired, but showing demo data for now (Settings → "Use demo data"), e.g.
   * to show the app off without exposing real data. Not a secret, so it is a
   * plain preference.
   */
  preferDemo: boolean;
};

type SessionActions = {
  hydrate: () => Promise<void>;
  completePairing: (input: { hubUrl: string; token: string; deviceId: string }) => Promise<void>;
  startDemo: () => Promise<void>;
  savePin: (pin: string) => Promise<void>;
  /** The real-API switch: flips a paired phone between its hub and the demo hub. */
  setPreferDemo: (on: boolean) => void;
  /** Unpair (or leave demo mode): forget the hub, the token and the PIN, and drop cached data. */
  reset: () => Promise<void>;
};

const PREFER_DEMO_KEY = 'nexus.preferDemo';

let hydration: Promise<void> | null = null;

/**
 * Pairing state for the whole app (Zustand: small, synchronous app state).
 * Data that comes from the hub lives in TanStack Query instead.
 */
export const useSession = create<SessionState & SessionActions>()((set) => ({
  hydrated: false,
  hubUrl: null,
  deviceId: null,
  paired: false,
  demoMode: false,
  hasPin: false,
  preferDemo: readPreference(PREFER_DEMO_KEY) === 'on',

  setPreferDemo: (on) => {
    writePreference(PREFER_DEMO_KEY, on ? 'on' : 'off');
    // Different data source: drop everything cached from the old one.
    queryClient.clear();
    set({ preferDemo: on });
  },

  hydrate: () => {
    hydration ??= (async () => {
      const [savedToken, hubUrl, deviceId, demoMode, hasPin] = await Promise.all([
        readSecure(storageKeys.token),
        readSecure(storageKeys.hubUrl),
        readSecure(storageKeys.deviceId),
        readSecure(storageKeys.demoMode),
        hasSavedPin(),
      ]);
      token = savedToken;
      set({
        hydrated: true,
        hubUrl,
        deviceId,
        paired: savedToken !== null && hubUrl !== null,
        demoMode: demoMode === 'true',
        hasPin,
      });
    })();
    return hydration;
  },

  completePairing: async ({ hubUrl, token: newToken, deviceId }) => {
    await writeSecure(storageKeys.token, newToken);
    await writeSecure(storageKeys.hubUrl, hubUrl);
    await writeSecure(storageKeys.deviceId, deviceId);
    await deleteSecure(storageKeys.demoMode);
    token = newToken;
    queryClient.clear();
    set({ hubUrl, deviceId, paired: true, demoMode: false });
  },

  startDemo: async () => {
    await writeSecure(storageKeys.demoMode, 'true');
    queryClient.clear();
    set({ demoMode: true });
  },

  savePin: async (pin) => {
    await savePin(pin);
    set({ hasPin: true });
  },

  reset: async () => {
    await Promise.all([
      deleteSecure(storageKeys.token),
      deleteSecure(storageKeys.hubUrl),
      deleteSecure(storageKeys.deviceId),
      deleteSecure(storageKeys.demoMode),
      clearPin(),
    ]);
    token = null;
    writePreference(PREFER_DEMO_KEY, 'off');
    queryClient.clear();
    set({
      hubUrl: null,
      deviceId: null,
      paired: false,
      demoMode: false,
      hasPin: false,
      preferDemo: false,
    });
  },
}));

/** Paired (or in demo mode) and a PIN is set: the tabs can open. */
export function selectIsReady(state: SessionState): boolean {
  return (state.paired || state.demoMode) && state.hasPin;
}

/**
 * Mock when the build flag asks for it, the user chose demo mode, or a paired
 * phone switched to demo data in Settings; otherwise the real hub.
 */
export function selectApiMode(state: Pick<SessionState, 'demoMode' | 'preferDemo'>): ApiMode {
  return appConfig.useMock || state.demoMode || state.preferDemo ? 'mock' : 'real';
}
