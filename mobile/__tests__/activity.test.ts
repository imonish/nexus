// The hub's audit log as the Activity screen shows it (lib/hub/activity.ts). The examples are
// real entries from the hub on the Legion.

import { createRealClient } from '@/lib/api/real';
import { toAuditEntry, toAuditPage } from '@/lib/hub/activity';
import type { ActionEntry } from '@/lib/hub/types';

// The real client also makes the demo hub, whose timers would outlive the test.
jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });

const entry = (extra: Partial<ActionEntry>): ActionEntry => ({
  id: 7,
  at: '2026-12-22T09:00:00Z',
  actor: 'phone',
  action: 'action.open_app',
  device_id: 'legion',
  result: 'ok',
  detail: 'Open notepad on legion: Opened notepad',
  ...extra,
});

const show = (extra: Partial<ActionEntry>) => {
  const { action, status, note, by, device_name } = toAuditEntry(entry(extra), 'phone');
  return { action, status, note, by, device_name };
};

describe('one entry', () => {
  it('says what was done, in the past tense', () => {
    expect(show({})).toEqual({
      action: 'Opened notepad',
      status: 'done',
      note: undefined,
      by: 'You',
      device_name: 'legion',
    });
    expect(
      show({
        action: 'action.kill_process',
        detail:
          'Close chrome.exe (PID 42) on legion (confirmed): Closed chrome.exe (PID 42), which had 3 windows',
      }).action,
    ).toBe('Closed Chrome');
    expect(
      show({
        action: 'action.ring_phone',
        device_id: 'phone',
        detail: 'Ring phone for 60 s: Ringing for 60 s',
      }).action,
    ).toBe('Rang phone');
  });

  it('says what a scene did', () => {
    expect(
      show({
        action: 'action.run_scene',
        detail: 'Run the home scene on legion: Opened vscode and chrome. Playing music on LEGION',
      }),
    ).toMatchObject({
      action: 'Ran the home scene',
      note: 'Opened vscode and chrome. Playing music on LEGION',
    });
  });

  it('says why something did not happen', () => {
    expect(
      show({
        result: 'error',
        detail: "Open cmd on legion: 'cmd' is not in AGENT_APPS on this laptop",
      }),
    ).toMatchObject({
      action: 'Open cmd',
      status: 'failed',
      note: "'cmd' is not in AGENT_APPS on this laptop",
    });
    expect(
      show({
        action: 'action.refused',
        result: 'refused',
        detail: 'Close dwm.exe (PID 9) on legion: protected',
      }),
    ).toMatchObject({
      action: 'Close Dwm',
      status: 'refused',
      note: 'Windows needs it, so Nexus never closes it',
    });
    const asked = 'Close Notepad.exe (PID 5) on legion';
    expect(
      show({ action: 'action.refused', result: 'offline', detail: 'Open x on legion' }),
    ).toMatchObject({ action: 'Open x', status: 'failed', note: 'It was offline' });
    expect(show({ action: 'action.cancelled', result: 'cancelled', detail: asked })).toMatchObject({
      action: 'Close Notepad',
      status: 'cancelled',
      note: undefined,
    });
    expect(show({ action: 'action.expired', result: 'expired', detail: asked }).status).toBe(
      'expired',
    );
  });

  it('shows pairing, and a device that was kept out', () => {
    const paired = { actor: 'owner', device_id: 'phone', detail: 'kind phone' };
    expect(show({ ...paired, action: 'device.registered' })).toMatchObject({
      action: 'Paired phone',
      by: 'Owner key',
      device_name: null,
    });
    expect(show({ ...paired, action: 'device.repaired' }).action).toBe('Paired phone again');
    expect(show({ ...paired, action: 'device.removed' }).action).toBe('Removed phone');
    expect(
      show({
        actor: 'legion',
        action: 'agent.refused',
        device_id: null,
        result: 'refused',
        detail: 'from 100.1.2.3',
      }),
    ).toEqual({
      action: 'Kept out a device calling itself “legion”',
      status: 'refused',
      note: 'From 100.1.2.3',
      by: null,
      device_name: null,
    });
  });

  it('shows music, and still something for an entry it does not know', () => {
    const music = { action: 'music.play', device_id: null };
    expect(show({ ...music, detail: 'Playing Clocks by Coldplay on LEGION' }).action).toBe(
      'Playing Clocks by Coldplay on LEGION',
    );
    expect(show({ ...music, result: 'error', detail: 'Spotify is not connected' })).toMatchObject({
      action: 'Play music',
      status: 'failed',
      note: 'Spotify is not connected',
    });
    expect(show({ action: 'later.thing', detail: '' }).action).toBe('later.thing');
  });
});

describe('pages', () => {
  const page = [entry({ id: 9 }), entry({ id: 8 })];

  it('goes on below the oldest entry, until a page is not full', () => {
    expect(toAuditPage(page, 2, null).next_cursor).toBe('8');
    expect(toAuditPage(page, 3, null).next_cursor).toBeNull();
    expect(toAuditPage([], 3, null)).toEqual({ items: [], next_cursor: null });
  });

  it('asks the hub for the short log and the next page', async () => {
    const original = globalThis.fetch;
    const fetcher = jest.fn(async () => new Response(JSON.stringify(page)));
    globalThis.fetch = fetcher as unknown as typeof fetch;
    try {
      const client = createRealClient({
        hubUrl: 'http://legion:8000',
        deviceId: 'phone',
        getToken: async () => 't',
      });
      const first = await client.getAuditLog({ limit: 2 });
      expect(first.items.map((item) => item.id)).toEqual(['9', '8']);
      await client.getAuditLog({ limit: 2, cursor: first.next_cursor });
      const urls = (fetcher.mock.calls as unknown as [string][]).map(([url]) => url);
      expect(urls).toEqual([
        'http://legion:8000/actions?brief=true&limit=2',
        'http://legion:8000/actions?brief=true&limit=2&before=8',
      ]);
    } finally {
      globalThis.fetch = original;
    }
  });
});
