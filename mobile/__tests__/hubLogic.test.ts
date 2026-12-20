import { applyLiveMessage, liveUrl } from '@/lib/hub/logic';
import type { DeviceSummary, StatusReport } from '@/lib/hub/types';

const report: StatusReport = {
  type: 'status',
  collected_at: '2026-12-20T09:00:00Z',
  system: {
    hostname: 'YOGA',
    cpu_percent: 12.5,
    cpu_count: 8,
    ram_total_mb: 16000,
    ram_used_mb: 8000,
    ram_percent: 50,
    disk_total_gb: 500,
    disk_used_gb: 200,
    disk_percent: 40,
    uptime_seconds: 3600,
    battery: null,
  },
  process_count: 120,
  top_processes: [],
  apps: ['notepad'],
};

const device = (id: string, extra: Partial<DeviceSummary> = {}): DeviceSummary => ({
  device_id: id,
  kind: 'laptop',
  online: false,
  created_at: null,
  last_seen: null,
  status: null,
  ...extra,
});

describe('hub address', () => {
  it('turns it into the live WebSocket address', () => {
    expect(liveUrl('http://legion:8000')).toBe('ws://legion:8000/ws/live');
    expect(liveUrl('https://legion')).toBe('wss://legion/ws/live');
  });
});

describe('device list', () => {
  it('applies every kind of live message', () => {
    let devices = applyLiveMessage([], { type: 'snapshot', devices: [device('yoga')] });
    devices = applyLiveMessage(devices, {
      type: 'status',
      device_id: 'yoga',
      received_at: '2026-12-20T09:00:05Z',
      status: report,
    });
    expect(devices[0]).toMatchObject({
      online: true,
      status: report,
      last_seen: '2026-12-20T09:00:05Z',
    });

    devices = applyLiveMessage(devices, {
      type: 'presence',
      device_id: 'yoga',
      online: false,
      at: 'x',
    });
    expect(devices[0].online).toBe(false);

    devices = applyLiveMessage(devices, { type: 'device_added', device: device('legion') });
    expect(devices.map((d) => d.device_id)).toEqual(['yoga', 'legion']);

    const before = devices;
    devices = applyLiveMessage(devices, { type: 'device_removed', device_id: 'yoga' });
    expect(devices.map((d) => d.device_id)).toEqual(['legion']);
    expect(before).toHaveLength(2); // the old list is not changed
  });
});
