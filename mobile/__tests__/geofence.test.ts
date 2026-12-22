import * as Location from 'expo-location';

import { resumePlaces, usePlaces } from '@/lib/places/geofence';
import { readPreference, writePreference } from '@/lib/preferences';

jest.mock('@/lib/preferences', () => {
  const saved = new Map<string, string>();
  return {
    readPreference: (key: string) => saved.get(key) ?? null,
    writePreference: (key: string, value: string) => saved.set(key, value),
  };
});
jest.mock('@/lib/agent/reportTask', () => ({ canRunInBackground: () => true }));
jest.mock('@/lib/agent/connection', () => ({ savedConnection: async () => null }));
jest.mock('expo-location', () => ({
  hasStartedGeofencingAsync: jest.fn(async () => false),
  startGeofencingAsync: jest.fn(async () => {}),
  stopGeofencingAsync: jest.fn(async () => {}),
}));

const started = jest.mocked(Location.hasStartedGeofencingAsync);

describe('the home and college log (NX-1204)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    writePreference('nexus.places.on', 'off');
    writePreference('nexus.places', JSON.stringify({ home: { latitude: 1, longitude: 2 } }));
  });

  it('starts again after the phone was restarted', async () => {
    writePreference('nexus.places.on', 'on');
    await resumePlaces();
    expect(Location.startGeofencingAsync).toHaveBeenCalledWith('nexus-places', [
      { identifier: 'home', latitude: 1, longitude: 2, radius: 200 },
    ]);
  });

  it('stays off when the owner never turned it on', async () => {
    await resumePlaces();
    expect(Location.startGeofencingAsync).not.toHaveBeenCalled();
  });

  it('stops watching when it is turned off', async () => {
    started.mockResolvedValueOnce(true);
    await usePlaces.getState().turnOff();
    expect(Location.stopGeofencingAsync).toHaveBeenCalledWith('nexus-places');
    expect(readPreference('nexus.places.on')).toBe('off');
  });
});
