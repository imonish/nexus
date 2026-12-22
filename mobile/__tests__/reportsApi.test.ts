import { createRealClient } from '@/lib/api/real';

jest.mock('expo-secure-store', () => ({
  getItemAsync: async () => 'secret-token',
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));

const HUB = 'http://legion:8000';
const day = {
  date: '2026-12-23',
  summary: 'You slept 7.5 hours.',
  kcal_min: 800,
  kcal_max: 1150,
  spent: 349.5,
  sleep_hours: 7.5,
  checkins_done: 1,
  checkins_total: 2,
};

describe('reports on the real hub', () => {
  const original = globalThis.fetch;
  const fetcher = jest.fn();
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const client = createRealClient({ hubUrl: HUB, deviceId: 'phone', getToken: async () => 't' });
  beforeEach(() => {
    fetcher.mockReset();
    globalThis.fetch = fetcher as unknown as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = original;
  });

  it('gets a day and a week as they are', async () => {
    const week = {
      week_start: '2026-12-21',
      summary: 'A week.',
      days: [day],
      habits: [{ title: 'Gym', done: 3, total: 4 }],
    };
    fetcher.mockResolvedValueOnce(answer(day)).mockResolvedValueOnce(answer(week));
    expect(await client.getDailyReport('2026-12-23')).toEqual(day);
    expect(await client.getWeeklyReport('2026-12-21')).toEqual(week);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      `${HUB}/reports/daily?date=2026-12-23`,
      `${HUB}/reports/weekly?week_start=2026-12-21`,
    ]);
  });

  it('says "no report" for a week without data', async () => {
    fetcher.mockResolvedValueOnce(answer({ detail: 'Nothing was logged in that week' }, 404));
    await expect(client.getWeeklyReport('2026-12-14')).rejects.toMatchObject({ status: 404 });
  });

  it('saves sleep and starts reading photos', async () => {
    fetcher
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(answer({ waiting: 2 }, 202));
    await client.saveSleep('2026-12-23', 6.5);
    expect(await client.processBasket()).toBe(2);
    const [[sleepUrl, sleep], [processUrl, process]] = fetcher.mock.calls;
    expect([sleep.method, sleepUrl, sleep.body]).toEqual([
      'PUT',
      `${HUB}/sleep/2026-12-23`,
      '{"hours":6.5}',
    ]);
    expect([process.method, processUrl]).toEqual(['POST', `${HUB}/basket/process`]);
  });
});
