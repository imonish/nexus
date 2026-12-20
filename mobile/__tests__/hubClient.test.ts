import { HubClient, HubError } from '@/lib/hub/client';

const connection = { hubUrl: 'http://legion:8000', deviceId: 'phone-app', token: 'secret-token' };

function fakeFetch(status: number, body: unknown) {
  return jest.fn(async () => new Response(body === null ? '' : JSON.stringify(body), { status }));
}

describe('HubClient', () => {
  it('signs every request with the token and device id, in headers', async () => {
    const fetcher = fakeFetch(200, []);
    await new HubClient(connection, fetcher as unknown as typeof fetch).devices();

    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://legion:8000/devices');
    expect(url).not.toContain('secret-token');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer secret-token',
      'X-Nexus-Device': 'phone-app',
    });
  });

  it('sends actions as JSON', async () => {
    const fetcher = fakeFetch(202, { action_id: 'a1', state: 'needs_confirmation' });
    const client = new HubClient(connection, fetcher as unknown as typeof fetch);

    const answer = await client.requestAction('yoga', {
      action: 'kill_process',
      pid: 20,
      name: 'chrome.exe',
    });

    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://legion:8000/devices/yoga/actions');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      action: 'kill_process',
      pid: 20,
      name: 'chrome.exe',
    });
    expect(answer.state).toBe('needs_confirmation');
  });

  it("turns the hub's error answer into a HubError", async () => {
    const fetcher = fakeFetch(410, { detail: 'This confirmation expired after 60 s; ask again' });
    const client = new HubClient(connection, fetcher as unknown as typeof fetch);

    await expect(client.confirm('a1')).rejects.toEqual(
      new HubError(410, 'This confirmation expired after 60 s; ask again'),
    );
  });

  it('calls the global fetch the way browsers require', async () => {
    const original = globalThis.fetch;
    const strictFetch = jest.fn(function (this: unknown) {
      // Like a browser: fetch called on any object but the global one fails.
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    globalThis.fetch = strictFetch as unknown as typeof fetch;
    try {
      await expect(new HubClient(connection).devices()).resolves.toEqual([]);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('checks /health without a token', async () => {
    const fetcher = fakeFetch(200, { status: 'ok', service: 'nexus-hub', version: '0.6.0' });
    await new HubClient(connection, fetcher as unknown as typeof fetch).health();

    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://legion:8000/health');
    expect(init.headers).not.toHaveProperty('Authorization');
  });

  it('explains a hub it cannot reach', async () => {
    const fetcher = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    const client = new HubClient(connection, fetcher as unknown as typeof fetch);

    await expect(client.devices()).rejects.toMatchObject({ status: 0 });
    await expect(client.devices()).rejects.toThrow('Is it running, and is Tailscale on?');
  });
});
