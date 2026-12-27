import { pairedKind } from '@/lib/agent/pairedKind';
import { HubError } from '@/lib/hub/client';

const away = new HubError(0, 'The hub is not reachable');
const noWait = jest.fn(async () => undefined);
const running = () => false;

describe('what this app was paired as', () => {
  beforeEach(() => noWait.mockClear());

  it('asks again until the hub is back, waiting longer each time', async () => {
    const ask = jest.fn(async () => ({ kind: 'phone' }));
    ask.mockRejectedValueOnce(away).mockRejectedValueOnce(away);
    await expect(pairedKind(ask, running, noWait)).resolves.toBe('phone');
    expect(noWait.mock.calls).toEqual([[1_000], [2_000]]);
  });

  it('gives up when the hub says no', async () => {
    const ask = jest.fn().mockRejectedValue(new HubError(401, 'Unknown token'));
    await expect(pairedKind(ask, running, noWait)).resolves.toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('stops when the app goes to the background', async () => {
    let closed = false;
    const ask = jest.fn().mockRejectedValue(away);
    const close = async () => {
      closed = true;
    };
    await expect(pairedKind(ask, () => closed, close)).resolves.toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
