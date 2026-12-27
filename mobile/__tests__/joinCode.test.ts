import { HubClient } from '@/lib/hub/client';
import { formatCode, isFullCode, readOffer, readQr } from '@/lib/hub/joinCode';

describe('pairing with a one-time code', () => {
  it('reads the link behind the QR code', () => {
    expect(readOffer({ hub: 'http://100.64.1.2:8000', code: 'K7MP-2XQA' })).toEqual({
      hubUrl: 'http://100.64.1.2:8000',
      code: 'K7MP-2XQA',
    });
    expect(readOffer({ hub: 'http://100.64.1.2:8000', code: 'short' })).toBeNull();
    expect(readOffer({ hub: 'javascript:alert(1)', code: 'K7MP-2XQA' })).toBeNull();
    expect(readOffer({ hub: ['a', 'b'], code: 'K7MP-2XQA' })).toBeNull();
    expect(readOffer({})).toBeNull();
  });

  it('reads the QR code itself, and nothing but a Nexus one', () => {
    const offer = { hubUrl: 'http://100.64.1.2:8000', code: 'K7MP-2XQA' };
    expect(readQr('http://100.64.1.2:8000/join#K7MP-2XQA')).toEqual(offer);
    expect(readQr(' http://100.64.1.2:8000/join#K7MP2XQA\n')).toEqual(offer);
    expect(readQr('http://100.64.1.2:8000/join')).toBeNull();
    expect(readQr('http://100.64.1.2:8000/join#short')).toBeNull();
    expect(readQr('https://example.com/other#K7MP-2XQA')).toBeNull();
    expect(readQr('upi://pay?pa=shop@bank')).toBeNull();
    expect(readQr('')).toBeNull();
  });

  it('formats a code while it is typed', () => {
    expect(formatCode('k7m')).toBe('K7M');
    expect(formatCode('k7mp 2xqa')).toBe('K7MP-2XQA');
    expect(formatCode('K7MP-')).toBe('K7MP');
    expect(formatCode('k7mp-2xqa99')).toBe('K7MP-2XQA');
    expect(isFullCode('K7MP-2XQA')).toBe(true);
    expect(isFullCode('K7MP-2XQ')).toBe(false);
  });

  it('sends the code in the body, and no token', async () => {
    const answer = { device_id: 'phone', kind: 'phone', token: 'new-token' };
    const fetcher = jest.fn(async () => new Response(JSON.stringify(answer)));
    const client = new HubClient(
      { hubUrl: 'http://100.64.1.2:8000', deviceId: '', token: '' },
      fetcher as unknown as typeof fetch,
    );
    expect(await client.join('K7MP-2XQA')).toEqual(answer);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://100.64.1.2:8000/join');
    expect(init.body).toBe('{"code":"K7MP-2XQA"}');
    expect(init.headers).not.toHaveProperty('Authorization');
  });
});
