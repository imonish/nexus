// Read the phone's own status (NX-601, NX-602): battery, model and where it is.
// Used by the phone agent (app open) and by the background task (app closed).

import * as Battery from 'expo-battery';
import * as Device from 'expo-device';
import * as Location from 'expo-location';

import { phoneBattery } from '@/lib/hub/logic';
import type { PhoneLocation, PhoneReport } from '@/lib/hub/types';

export function toPhoneLocation(position: Location.LocationObject): PhoneLocation {
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy_m: position.coords.accuracy ?? null,
    located_at: new Date(position.timestamp).toISOString(),
  };
}

/** Ask once for "while using the app" location. False if the owner says no. */
export async function allowLocation(): Promise<boolean> {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Location.requestForegroundPermissionsAsync()).granted;
}

/** The phone's last known place, without switching GPS on. Null if not allowed or unknown. */
export async function lastKnownLocation(): Promise<PhoneLocation | null> {
  try {
    if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
    const position = await Location.getLastKnownPositionAsync();
    return position ? toPhoneLocation(position) : null;
  } catch {
    return null;
  }
}

export async function readPhoneStatus(
  location: PhoneLocation | null,
  background = false,
): Promise<PhoneReport> {
  const [level, state, lowPower] = await Promise.all([
    Battery.getBatteryLevelAsync(),
    Battery.getBatteryStateAsync(),
    Battery.isLowPowerModeEnabledAsync(),
  ]);
  const model = [Device.manufacturer, Device.modelName].filter(Boolean).join(' ');
  return {
    type: 'phone_status',
    collected_at: new Date().toISOString(),
    model: model.slice(0, 80),
    os_version: `${Device.osName ?? 'Android'} ${Device.osVersion ?? ''}`.trim().slice(0, 40),
    battery: phoneBattery(level, state, lowPower),
    location,
    background,
  };
}
