import { isLiveFeature } from '@/lib/api/client';
import { createRealClient } from '@/lib/api/real';
import { fromISODate } from '@/lib/dates';
import { eventsFor } from '@/lib/hub/live';

jest.mock('expo-secure-store', () => ({
  getItemAsync: async () => 'secret-token',
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));
// The real client also makes the demo hub, whose timers would outlive the test.
jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });

const HUB = 'http://legion:8000';
const gym = { title: 'Gym', time: '18:30', days: [1, 3, 5], ask_checkin: true };
const checkin = { id: 'r1_2026-12-23', routine_id: 'r1', date: '2026-12-23' };

const client = () =>
  createRealClient({ hubUrl: HUB, deviceId: 'phone', getToken: async () => 'secret-token' });
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('routines, check-ins and places on the real hub', () => {
  const original = globalThis.fetch;
  const fetcher = jest.fn();
  beforeEach(() => {
    fetcher.mockReset();
    globalThis.fetch = fetcher as unknown as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = original;
  });
  const sent = () =>
    fetcher.mock.calls.map(([url, init]) => [
      init.method,
      String(url).replace(HUB, ''),
      init.body === undefined ? null : JSON.parse(init.body),
    ]);

  it('adds, changes and deletes a routine', async () => {
    fetcher
      .mockResolvedValueOnce(answer({ id: 'r1', ...gym }, 201))
      .mockResolvedValueOnce(answer({ id: 'r1', ...gym }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const saved = await client().createRoutine(gym);
    await client().updateRoutine('r1', saved); // the editor passes a whole routine, with its id
    await client().deleteRoutine('r1');

    expect(sent()).toEqual([
      ['POST', '/routines', gym],
      ['PUT', '/routines/r1', gym],
      ['DELETE', '/routines/r1', null],
    ]);
  });

  it('asks for one day and answers a check-in', async () => {
    fetcher
      .mockResolvedValueOnce(answer([{ ...checkin, answer: null, answered_at: null }]))
      .mockResolvedValueOnce(answer({ ...checkin, answer: 'yes', answered_at: 'now' }));
    const [open] = await client().getCheckins('2026-12-23');
    const done = await client().answerCheckin(open!.id, 'yes');

    expect(open).toEqual({ ...checkin, answer: null, answered_at: undefined });
    expect(done.answer).toBe('yes');
    expect(sent()).toEqual([
      ['GET', '/checkins?date=2026-12-23', null],
      ['POST', '/checkins/r1_2026-12-23', { answer: 'yes' }],
    ]);
  });

  it('asks for the places of this phone’s own day', async () => {
    fetcher.mockResolvedValueOnce(answer([]));
    await client().getPlaceEvents('2026-12-23');
    const { searchParams } = new URL(fetcher.mock.calls[0][0]);
    expect(searchParams.get('start')).toBe(fromISODate('2026-12-23').toISOString());
    expect(searchParams.get('end')).toBe(fromISODate('2026-12-24').toISOString());
  });

  it('is live, and looks again when the hub says something changed', () => {
    expect(isLiveFeature('real', 'life')).toBe(true);
    expect(eventsFor([], { type: 'life' })).toEqual([{ type: 'life_update' }]);
  });
});
