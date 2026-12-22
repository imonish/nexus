import * as Location from 'expo-location';
import { create } from 'zustand';

import { readPreference, writePreference } from '@/lib/preferences';

const KEY = 'nexus.shareLocation';

/** The owner's choice, also readable in a background task. */
export const sharesLocation = () => readPreference(KEY) === 'on';

type SharingState = {
  enabled: boolean;
  busy: boolean;
};

type SharingActions = {
  /** Re-reads the saved choice, and turns it off if Android's permission was taken away. */
  refresh: () => Promise<void>;
  turnOn: () => Promise<'on' | 'denied'>;
  turnOff: () => Promise<void>;
};

/**
 * Location sharing for Find my phone. The choice survives restarts.
 *
 * This asks only for "while using the app": the phone agent sends the place while Nexus is open,
 * and the background report (NX-604) sends the last place Android already knew. "Allow all the
 * time" is asked for in one place only: logging home and college (lib/places/geofence.ts).
 */
export const useLocationSharing = create<SharingState & SharingActions>()((set) => ({
  enabled: readPreference(KEY) === 'on',
  busy: false,

  refresh: async () => {
    if (readPreference(KEY) !== 'on') {
      set({ enabled: false });
      return;
    }
    try {
      const permission = await Location.getForegroundPermissionsAsync();
      set({ enabled: permission.granted });
    } catch {
      set({ enabled: false });
    }
  },

  turnOn: async () => {
    set({ busy: true });
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) return 'denied';
      writePreference(KEY, 'on');
      set({ enabled: true });
      return 'on';
    } catch {
      return 'denied';
    } finally {
      set({ busy: false });
    }
  },

  turnOff: async () => {
    writePreference(KEY, 'off');
    set({ enabled: false });
  },
}));
