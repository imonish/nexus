import { createRealClient } from '@/lib/api/real';
import { fromISODate } from '@/lib/dates';
import { toAuditEntry } from '@/lib/hub/activity';
import { hubFile } from '@/lib/hub/files';
import { eventsFor } from '@/lib/hub/live';
import type { HubBasketItem } from '@/lib/hub/types';
import { useSession } from '@/lib/store/session';

jest.mock('expo-secure-store', () => ({
  getItemAsync: async () => 'secret-token',
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));
// The real client also makes the demo hub, whose timers would outlive the test.
jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });

const HUB = 'http://legion:8000';
const note: HubBasketItem = {
  id: 'n1',
  kind: 'note',
  status: 'processed',
  created_at: '2026-12-22T10:00:00Z',
  text: 'Service the bike',
  image_url: null,
  result: null,
};
const shown = { id: 'n1', kind: 'note', status: 'processed', created_at: note.created_at };

const client = () =>
  createRealClient({ hubUrl: `${HUB}/`, deviceId: 'phone', getToken: async () => 'secret-token' });
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('the basket on the real hub', () => {
  const original = globalThis.fetch;
  const fetcher = jest.fn();
  beforeEach(() => {
    fetcher.mockReset();
    globalThis.fetch = fetcher as unknown as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = original;
  });

  it('deletes an item, and hears when another phone did', async () => {
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await client().deleteBasketItem('n1');
    const [url, init] = fetcher.mock.calls[0];
    expect([url, init.method]).toEqual([`${HUB}/basket/n1`, 'DELETE']);
    expect(eventsFor([], { type: 'basket_gone', id: 'n1' })).toEqual([
      { type: 'basket_gone', data: { id: 'n1' } },
    ]);
  });

  it('asks for this phone’s own day or week', async () => {
    fetcher.mockImplementation(async () => answer([note]));
    const items = await client().getBasket({ date: '2026-12-22', range: 'day' });
    await client().getBasket({ date: '2026-12-22', range: 'week' });

    expect(items).toEqual([{ ...shown, text: 'Service the bike' }]);
    const spans = fetcher.mock.calls.map(([url]) => {
      const { searchParams } = new URL(url);
      return [searchParams.get('start'), searchParams.get('end')];
    });
    const at = (day: string) => fromISODate(day).toISOString();
    expect(spans).toEqual([
      [at('2026-12-22'), at('2026-12-23')],
      [at('2026-12-21'), at('2026-12-28')],
    ]);
  });

  it('uploads a photo as the file itself, with its tag', async () => {
    fetcher
      .mockResolvedValueOnce(new Response(new Uint8Array([255, 216])))
      .mockResolvedValueOnce(answer({ ...note, kind: 'receipt', status: 'pending', text: null }));
    const image = { uri: 'file:///cache/p.jpg', name: 'p.jpg', type: 'image/jpeg' };
    const item = await client().addBasketImage({ kind: 'receipt', image });

    const [url, init] = fetcher.mock.calls[1];
    expect(url).toBe(`${HUB}/basket/photo?kind=receipt`);
    expect(Array.from(init.body)).toEqual([255, 216]);
    expect(init.headers).toMatchObject({ 'Content-Type': 'image/jpeg' });
    expect(item.status).toBe('pending');
  });

  it('sends a spoken note and shows why it failed', async () => {
    const audio = { uri: 'file:///cache/n.m4a', name: 'n.m4a', type: 'audio/m4a' };
    fetcher
      .mockResolvedValueOnce(new Response(new Uint8Array([1])))
      .mockResolvedValueOnce(answer(note));
    expect((await client().addVoiceNote(audio)).text).toBe('Service the bike');
    expect(fetcher.mock.calls[1][0]).toBe(`${HUB}/notes/voice`);

    const detail = "I didn't hear any words. Please try again";
    fetcher
      .mockResolvedValueOnce(new Response(new Uint8Array([1])))
      .mockResolvedValueOnce(answer({ detail }, 422));
    await expect(client().addVoiceNote(audio)).rejects.toMatchObject({ message: detail });
  });

  it('corrects an item and searches by meaning', async () => {
    fetcher.mockResolvedValueOnce(answer(note));
    await client().updateBasketItem('n1', { text: 'x' });
    expect(fetcher.mock.calls[0][0]).toBe(`${HUB}/basket/n1`);
    expect(fetcher.mock.calls[0][1]).toMatchObject({ method: 'PATCH', body: '{"text":"x"}' });

    fetcher.mockResolvedValueOnce(answer([{ item: note, score: 0.65 }]));
    const hits = await client().searchNotes(' car & repair ');
    expect(fetcher.mock.calls[1][0]).toBe(`${HUB}/notes/search?q=car%20%26%20repair`);
    expect(hits).toEqual([{ item: { ...shown, text: 'Service the bike' }, score: 0.65 }]);
  });

  it('is live, and hears about new items', () => {
    expect(eventsFor([], { type: 'basket', item: note })).toEqual([
      { type: 'basket_update', data: { ...shown, text: 'Service the bike' } },
    ]);
  });

  it('says in the activity list what was added, never the note itself', () => {
    const entry = { id: 1, at: note.created_at, actor: 'phone', action: 'basket.changed' };
    expect(
      toAuditEntry({ ...entry, device_id: null, result: 'ok', detail: 'Saved a note' }, 'phone'),
    ).toMatchObject({ action: 'Saved a note', by: 'You', device_name: null });
  });

  it('gives the token to the hub only', async () => {
    useSession.setState({ hubUrl: `${HUB}/`, deviceId: 'phone' });
    expect(await hubFile('/basket/n1/photo')).toMatchObject({ uri: `${HUB}/basket/n1/photo` });
    expect(await hubFile('https://example.com/x.jpg')).toEqual({
      uri: 'https://example.com/x.jpg',
    });
    expect(await hubFile('file:///cache/p.jpg')).toEqual({ uri: 'file:///cache/p.jpg' });
  });
});
