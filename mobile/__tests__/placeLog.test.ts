import type { PlaceEvent } from '@/lib/api/types';
import { HubError } from '@/lib/hub/client';
import {
  forgetWhereWeAre,
  noticePlace,
  readSpots,
  saveSpot,
  sendPlaceEvents,
  waitingEvents,
} from '@/lib/places/placeLog';

const mockStored = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItem: (key: string) => mockStored.get(key) ?? null,
  setItem: (key: string, value: string) => void mockStored.set(key, value),
}));

const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 2, minute));
const left: PlaceEvent = { place: 'home', event: 'left', at: at(40).toISOString() };

describe('logging home and college', () => {
  beforeEach(() => mockStored.clear());

  it('logs a real change, not what Android says at the start or twice', () => {
    expect(noticePlace('home', true, at(0))).toBeNull(); // logging starts: we are home
    expect(noticePlace('college', false, at(0))).toBeNull();
    expect(noticePlace('home', true, at(5))).toBeNull();
    expect(noticePlace('home', false, at(40))).toEqual(left);
    expect(noticePlace('home', false, at(41))).toBeNull();
    expect(noticePlace('college', true, at(55))?.event).toBe('reached');
    expect(waitingEvents()).toHaveLength(2);
  });

  it('starts over when a place moves or logging was off', () => {
    noticePlace('home', true, at(0));
    saveSpot('home', { latitude: 1, longitude: 2 });
    expect(readSpots()).toEqual({ home: { latitude: 1, longitude: 2 } });
    expect(noticePlace('home', false, at(1))).toBeNull();
    forgetWhereWeAre();
    expect(noticePlace('home', true, at(2))).toBeNull();
  });

  it('keeps events until the hub has them, and never sends where a place is', async () => {
    saveSpot('home', { latitude: 1, longitude: 2 });
    noticePlace('home', true, at(0));
    noticePlace('home', false, at(40));
    const send = jest.fn().mockRejectedValueOnce(new Error('no network'));
    await sendPlaceEvents(send);
    expect(waitingEvents()).toEqual([left]);
    await sendPlaceEvents(send);
    expect(send.mock.calls).toEqual([[left], [left]]);
    expect(waitingEvents()).toEqual([]);
  });

  it('drops only what the hub calls wrong, and sends once at a time', async () => {
    noticePlace('home', true, at(0));
    noticePlace('home', false, at(40));
    const notPaired = jest.fn().mockRejectedValue(new HubError(401, 'Unknown device'));
    await sendPlaceEvents(notPaired);
    expect(waitingEvents()).toHaveLength(1);
    const wrong = jest.fn().mockRejectedValue(new HubError(422, 'Wrong'));
    await Promise.all([sendPlaceEvents(wrong), sendPlaceEvents(wrong)]);
    expect(wrong).toHaveBeenCalledTimes(1);
    expect(waitingEvents()).toHaveLength(0);
  });
});
