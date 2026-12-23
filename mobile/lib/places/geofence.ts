// NX-1204: Android watches two circles (home and college) and wakes the app when the phone
// crosses one, even with the app closed. That needs "Allow all the time", so it is off until the
// owner turns it on in Life, and works only in our own build (see lib/agent/reportTask.ts).

import * as Location from 'expo-location';
import { create } from 'zustand';

import { savedConnection } from '@/lib/agent/connection';
import { canRunInBackground } from '@/lib/agent/reportTask';
import type { PlaceName } from '@/lib/api/types';
import { HubClient } from '@/lib/hub/client';
import { readPreference, writePreference } from '@/lib/preferences';

import {
  forgetWhereWeAre,
  noticePlace,
  readSpots,
  saveSpot,
  sendPlaceEvents,
  type Spots,
} from './placeLog';

const PLACES_TASK = 'nexus-places';
const ENABLED = 'nexus.places.on';
/** Metres. Smaller circles flicker, because Wi-Fi and mobile positions jump around. */
const RADIUS = 200;

export const placesSupported = canRunInBackground();

type FenceData = {
  data?: { eventType: Location.GeofencingEventType; region: Location.LocationRegion };
  error?: unknown;
};

/** Send what waits, if this phone is paired with a real hub. */
export async function sendWaitingPlaces(): Promise<void> {
  const connection = await savedConnection();
  if (!connection) return;
  const client = new HubClient(connection);
  await sendPlaceEvents((event) => client.addPlaceEvent(event));
}

/** Defined as the app loads (lib/agent/backgroundTask.ts), so Android can run it on its own. */
export function definePlacesTask(): void {
  if (!placesSupported) return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see lib/agent/reportTask.ts
  const TaskManager = require('expo-task-manager') as typeof import('expo-task-manager');
  TaskManager.defineTask(PLACES_TASK, async ({ data, error }: FenceData) => {
    if (error || !data) return;
    const inside = data.eventType === Location.GeofencingEventType.Enter;
    noticePlace(data.region.identifier as PlaceName, inside, new Date());
    await sendWaitingPlaces();
  });
}

async function watch(spots: Spots): Promise<void> {
  const regions = Object.entries(spots).map(([identifier, spot]) => ({
    identifier,
    ...spot,
    radius: RADIUS,
  }));
  if (regions.length > 0) await Location.startGeofencingAsync(PLACES_TASK, regions);
}

async function stopWatching(): Promise<void> {
  if (await Location.hasStartedGeofencingAsync(PLACES_TASK)) {
    await Location.stopGeofencingAsync(PLACES_TASK);
  }
}

/** On every start of the app: Android forgets its circles after a restart of the phone. */
export async function resumePlaces(): Promise<void> {
  if (!placesSupported) return;
  if (
    readPreference(ENABLED) === 'on' &&
    !(await Location.hasStartedGeofencingAsync(PLACES_TASK))
  ) {
    // What happened in between is unknown, so nothing is logged for it.
    forgetWhereWeAre();
    await watch(readSpots());
  }
  await sendWaitingPlaces();
}

type PlacesState = {
  spots: Spots;
  enabled: boolean;
  busy: boolean;
  /** "This is home": saves where the phone is now. */
  setHere: (place: PlaceName) => Promise<'saved' | 'denied' | 'failed'>;
  turnOn: () => Promise<'on' | 'denied' | 'failed'>;
  turnOff: () => Promise<void>;
};

export const usePlaces = create<PlacesState>()((set, get) => ({
  spots: placesSupported ? readSpots() : {},
  enabled: placesSupported && readPreference(ENABLED) === 'on',
  busy: false,

  setHere: async (place) => {
    set({ busy: true });
    try {
      if (!(await Location.requestForegroundPermissionsAsync()).granted) return 'denied';
      const { coords } = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      const spots = saveSpot(place, { latitude: coords.latitude, longitude: coords.longitude });
      set({ spots });
      if (get().enabled) await watch(spots);
      return 'saved';
    } catch {
      return 'failed'; // e.g. location is switched off on the phone
    } finally {
      set({ busy: false });
    }
  },

  turnOn: async () => {
    set({ busy: true });
    try {
      // Android wants "while using the app" first, then opens its settings page for the rest.
      if (!(await Location.requestForegroundPermissionsAsync()).granted) return 'denied';
      if (!(await Location.requestBackgroundPermissionsAsync()).granted) return 'denied';
      forgetWhereWeAre();
      await watch(get().spots);
      writePreference(ENABLED, 'on');
      set({ enabled: true });
      return 'on';
    } catch {
      return 'failed';
    } finally {
      set({ busy: false });
    }
  },

  turnOff: async () => {
    writePreference(ENABLED, 'off');
    set({ enabled: false });
    await stopWatching().catch(() => {});
  },
}));
