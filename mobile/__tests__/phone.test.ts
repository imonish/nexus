// Day 6: the phone's pure logic (battery, place, map, commands).

import { HubClient } from '@/lib/hub/client';
import {
  agentUrl,
  applyLiveMessage,
  isPhoneReport,
  laptopReport,
  osmEmbedUrl,
  phoneBattery,
  planCommand,
} from '@/lib/hub/logic';
import type { DeviceSummary, PhoneReport } from '@/lib/hub/types';

const report: PhoneReport = {
  type: 'phone_status',
  collected_at: '2026-12-20T09:00:00Z',
  model: 'OnePlus CPH2449',
  os_version: 'Android 15',
  battery: { percent: 57, state: 'charging', low_power_mode: false },
  location: {
    latitude: 12.97161,
    longitude: 77.59463,
    accuracy_m: 18.4,
    located_at: '2026-12-20T08:59:00Z',
  },
  background: false,
};

const phone: DeviceSummary = {
  device_id: 'phone',
  kind: 'phone',
  online: true,
  created_at: null,
  last_seen: '2026-12-20T09:00:01Z',
  status: report,
};

describe('battery', () => {
  it('turns Android numbers into our report', () => {
    expect(phoneBattery(0.573, 2, false)).toEqual({
      percent: 57.3,
      state: 'charging',
      low_power_mode: false,
    });
    expect(phoneBattery(1, 3, false)?.state).toBe('full');
    expect(phoneBattery(0.8, 4, false)?.state).toBe('not_charging');
    expect(phoneBattery(0.2, 1, true)).toEqual({
      percent: 20,
      state: 'unplugged',
      low_power_mode: true,
    });
    expect(phoneBattery(0.5, 9, false)?.state).toBe('unknown');
    expect(phoneBattery(-1, 0, false)).toBeNull();
  });
});

describe('place', () => {
  it('builds an OpenStreetMap embed around the place, with a pin', () => {
    const url = osmEmbedUrl(12.97161, 77.59463);
    expect(url.startsWith('https://www.openstreetmap.org/export/embed.html?')).toBe(true);
    expect(url).toContain('bbox=77.58463%2C12.96661%2C77.60463%2C12.97661');
    expect(url).toContain('marker=12.97161%2C77.59463');
  });
});

describe('reports', () => {
  it('tells phone reports from laptop reports', () => {
    expect(isPhoneReport(report)).toBe(true);
    expect(isPhoneReport(null)).toBe(false);
    expect(laptopReport(phone)).toBeNull();
  });

  it('applies a live phone report', () => {
    const devices = applyLiveMessage([{ ...phone, status: null, online: false }], {
      type: 'status',
      device_id: 'phone',
      received_at: '2026-12-20T09:01:00Z',
      status: report,
    });
    expect(devices[0]).toMatchObject({ online: true, status: report });
  });

  it('knows the agent socket address', () => {
    expect(agentUrl('http://100.101.102.103:8000')).toBe('ws://100.101.102.103:8000/ws/agent');
  });
});

describe('commands from the hub', () => {
  it('rings, within 5 to 120 s', () => {
    expect(planCommand({ type: 'command', id: 'c1', action: 'ring', seconds: 30 })).toEqual({
      ringSeconds: 30,
      result: { type: 'result', id: 'c1', ok: true, message: 'Ringing for 30 s' },
    });
    expect(
      planCommand({ type: 'command', id: 'c2', action: 'ring', seconds: 999 }).ringSeconds,
    ).toBe(120);
    expect(planCommand({ type: 'command', id: 'c3', action: 'ring' }).ringSeconds).toBe(30);
  });

  it('refuses anything else', () => {
    expect(planCommand({ type: 'command', id: 'c4', action: 'kill_process' })).toEqual({
      ringSeconds: null,
      result: {
        type: 'result',
        id: 'c4',
        ok: false,
        message: 'A phone cannot do "kill_process"',
      },
    });
  });
});

describe('HubClient (Day 6)', () => {
  const connection = { hubUrl: 'http://legion:8000', deviceId: 'phone', token: 't' };

  it('asks who it is, and posts a background report as JSON', async () => {
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ name: 'phone', kind: 'phone' }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ received_at: 'x' }), { status: 200 }));
    const client = new HubClient(connection, fetcher as unknown as typeof fetch);

    expect(await client.me()).toEqual({ name: 'phone', kind: 'phone' });
    await client.postReport({ ...report, background: true });

    const [url, init] = fetcher.mock.calls[1] as [string, RequestInit];
    expect(url).toBe('http://legion:8000/agent/report');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });
    expect(JSON.parse(String(init.body)).background).toBe(true);
  });
});
