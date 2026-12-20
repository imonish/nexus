import {
  applyLiveMessage,
  batteryLabel,
  liveUrl,
  machines,
  normalizeHubUrl,
  pinProblem,
  timeAgo,
  visibleProcesses,
} from '../logic';
import type { DeviceSummary, ProcessInfo, StatusReport } from '../types';

const report = (battery: StatusReport['system']['battery']): StatusReport => ({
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
    battery,
  },
  process_count: 120,
  top_processes: [],
  apps: ['notepad'],
});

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
  it('accepts http and https addresses and drops a trailing slash', () => {
    expect(normalizeHubUrl(' http://legion:8000/ ')).toBe('http://legion:8000');
    expect(normalizeHubUrl('https://100.64.0.1:8000')).toBe('https://100.64.0.1:8000');
  });

  it('refuses anything else', () => {
    expect(normalizeHubUrl('legion:8000')).toBeNull();
    expect(normalizeHubUrl('http://')).toBeNull();
    expect(normalizeHubUrl('http://legion:8000/devices')).toBeNull();
  });

  it('turns it into the live WebSocket address', () => {
    expect(liveUrl('http://legion:8000')).toBe('ws://legion:8000/ws/live');
    expect(liveUrl('https://legion')).toBe('wss://legion/ws/live');
  });
});

describe('labels', () => {
  const now = new Date('2026-12-20T10:00:00Z');

  it('says how long ago', () => {
    expect(timeAgo('2026-12-20T09:59:57Z', now)).toBe('3 s ago');
    expect(timeAgo('2026-12-20T09:55:00Z', now)).toBe('5 min ago');
    expect(timeAgo('2026-12-20T07:00:00Z', now)).toBe('3 h ago');
    expect(timeAgo(null, now)).toBe('never');
  });

  it('describes the battery', () => {
    expect(batteryLabel(device('a', { status: report({ percent: 80, plugged_in: false, minutes_left: 150 }) }))).toBe(
      '80% · 150 min left',
    );
    expect(batteryLabel(device('a', { status: report({ percent: 100, plugged_in: true, minutes_left: null }) }))).toBe(
      '100% · plugged in',
    );
    expect(batteryLabel(device('a', { status: report(null) }))).toBe('no battery');
    expect(batteryLabel(device('a'))).toBe('–');
  });
});

describe('device list', () => {
  it('shows machines only, online ones first', () => {
    const list = machines([
      device('yoga'),
      device('phone-app', { kind: 'app', online: true }),
      device('legion', { online: true }),
    ]);
    expect(list.map((d) => d.device_id)).toEqual(['legion', 'yoga']);
  });

  it('applies every kind of live message', () => {
    let devices = applyLiveMessage([], { type: 'snapshot', devices: [device('yoga')] });
    const status = report(null);
    devices = applyLiveMessage(devices, {
      type: 'status',
      device_id: 'yoga',
      received_at: '2026-12-20T09:00:05Z',
      status,
    });
    expect(devices[0]).toMatchObject({ online: true, status, last_seen: '2026-12-20T09:00:05Z' });

    devices = applyLiveMessage(devices, { type: 'presence', device_id: 'yoga', online: false, at: 'x' });
    expect(devices[0].online).toBe(false);

    devices = applyLiveMessage(devices, { type: 'device_added', device: device('legion') });
    expect(devices.map((d) => d.device_id)).toEqual(['yoga', 'legion']);

    const before = devices;
    devices = applyLiveMessage(devices, { type: 'device_removed', device_id: 'yoga' });
    expect(devices.map((d) => d.device_id)).toEqual(['legion']);
    expect(before).toHaveLength(2); // the old list is not changed
  });
});

describe('process list', () => {
  const processes: ProcessInfo[] = [
    { pid: 10, name: 'Code.exe', cpu_percent: 1, memory_mb: 900 },
    { pid: 20, name: 'chrome.exe', cpu_percent: 9, memory_mb: 300 },
    { pid: 30, name: 'audiodg.exe', cpu_percent: 0, memory_mb: 20 },
  ];
  const names = (list: ProcessInfo[]) => list.map((p) => p.name);

  it('sorts by CPU, memory or name', () => {
    expect(names(visibleProcesses(processes, 'cpu', ''))).toEqual(['chrome.exe', 'Code.exe', 'audiodg.exe']);
    expect(names(visibleProcesses(processes, 'memory', ''))).toEqual(['Code.exe', 'chrome.exe', 'audiodg.exe']);
    expect(names(visibleProcesses(processes, 'name', ''))).toEqual(['audiodg.exe', 'chrome.exe', 'Code.exe']);
  });

  it('searches by name or exact PID', () => {
    expect(names(visibleProcesses(processes, 'cpu', 'CHROME'))).toEqual(['chrome.exe']);
    expect(names(visibleProcesses(processes, 'cpu', '30'))).toEqual(['audiodg.exe']);
  });
});

describe('PIN rules', () => {
  it.each([
    ['1234', null],
    ['90817263', null],
    ['123', 'Use at least 4 digits'],
    ['123456789', 'Use at most 8 digits'],
    ['12a4', 'Use digits only'],
    ['0000', 'Do not repeat one digit'],
  ])('%s', (pin, problem) => {
    expect(pinProblem(pin)).toBe(problem);
  });
});
