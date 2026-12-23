// NX-1204: when the phone left or reached home or college.
//
// Where those places are stays on this phone. The hub only gets "left home, 08:10". Events wait
// here until the hub has them, because the phone is often between Wi-Fi and mobile data at the
// very moment it leaves home.

import type { PlaceEvent, PlaceName } from '@/lib/api/types';
import { HubError } from '@/lib/hub/client';
import { readPreference, writePreference } from '@/lib/preferences';

export type Spot = { latitude: number; longitude: number };
export type Spots = Partial<Record<PlaceName, Spot>>;
/** Is the phone inside this place? Missing: not known yet. */
type Inside = Partial<Record<PlaceName, boolean>>;

const SPOTS = 'nexus.places';
const INSIDE = 'nexus.places.inside';
const WAITING = 'nexus.places.waiting';
/** Kept small: it is a few days without the hub, and secure storage is not for long lists. */
const MAX_WAITING = 20;

function read<T>(key: string, empty: T): T {
  try {
    return (JSON.parse(readPreference(key) ?? 'null') as T | null) ?? empty;
  } catch {
    return empty;
  }
}

const write = (key: string, value: unknown) => writePreference(key, JSON.stringify(value));

export const readSpots = () => read<Spots>(SPOTS, {});
export const waitingEvents = () => read<PlaceEvent[]>(WAITING, []);

/** Remember a place. Whether the phone is there is found out again, without logging it. */
export function saveSpot(place: PlaceName, spot: Spot): Spots {
  const spots = { ...readSpots(), [place]: spot };
  write(SPOTS, spots);
  const inside = read<Inside>(INSIDE, {});
  delete inside[place];
  write(INSIDE, inside);
  return spots;
}

/** Logging was off for a while: what we knew may be wrong by now. */
export function forgetWhereWeAre(): void {
  write(INSIDE, {});
}

/**
 * Android says the phone is inside or outside a place. It also says so for every place when the
 * logging starts, and sometimes twice. Only a real change is an event.
 */
export function noticePlace(place: PlaceName, isInside: boolean, at: Date): PlaceEvent | null {
  const inside = read<Inside>(INSIDE, {});
  const before = inside[place];
  if (before === isInside) return null;
  write(INSIDE, { ...inside, [place]: isInside });
  if (before === undefined) return null;
  const event: PlaceEvent = {
    place,
    event: isInside ? 'reached' : 'left',
    at: at.toISOString(),
  };
  write(WAITING, [...waitingEvents(), event].slice(-MAX_WAITING));
  return event;
}

let sending: Promise<void> | null = null;

/** Give the hub what waits. What it has is forgotten here; without the hub it waits on. */
export function sendPlaceEvents(send: (event: PlaceEvent) => Promise<unknown>): Promise<void> {
  sending ??= (async () => {
    for (const event of waitingEvents()) {
      try {
        await send(event);
      } catch (error) {
        const refused = error instanceof HubError && [400, 422].includes(error.status);
        if (!refused) return; // the hub is off, or this phone is not paired: next time
      }
      write(
        WAITING,
        waitingEvents().filter((entry) => entry.at !== event.at || entry.place !== event.place),
      );
    }
  })().finally(() => {
    sending = null;
  });
  return sending;
}
