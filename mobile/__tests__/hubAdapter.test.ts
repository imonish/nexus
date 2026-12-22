// The translation between the hub's JSON and the screens' shapes (lib/hub/adapter.ts),
// and the live messages turned into screen events (lib/hub/live.ts).

import {
  describeAction,
  RING_SECONDS,
  toActionResult,
  toApps,
  toDevices,
  toHubAction,
  toLocation,
  toProcess,
  unsupportedMessage,
} from '@/lib/hub/adapter';
import { eventsFor } from '@/lib/hub/live';
import type { ActionResponse, DeviceSummary, PhoneReport, StatusReport } from '@/lib/hub/types';

const laptopStatus: StatusReport = {
  type: 'status',
  collected_at: '2026-12-20T09:00:00Z',
  system: {
    hostname: 'LEGION',
    cpu_percent: 23.4,
    cpu_count: 12,
    ram_total_mb: 16000,
    ram_used_mb: 9000,
    ram_percent: 56.2,
    disk_total_gb: 500,
    disk_used_gb: 200,
    disk_percent: 40,
    uptime_seconds: 7200,
    battery: { percent: 81.6, plugged_in: true, minutes_left: null },
  },
  process_count: 220,
  top_processes: [],
  apps: ['notepad', 'calculator'],
};

const phoneStatus: PhoneReport = {
  type: 'phone_status',
  collected_at: '2026-12-20T09:00:00Z',
  model: 'OnePlus CPH2487',
  os_version: 'Android 15',
  battery: { percent: 64.4, state: 'full', low_power_mode: false },
  location: {
    latitude: 10.5,
    longitude: 76.2,
    accuracy_m: 12.3,
    located_at: '2026-12-20T08:59:00Z',
  },
  background: false,
};

const summary = (id: string, extra: Partial<DeviceSummary> = {}): DeviceSummary => ({
  device_id: id,
  kind: 'laptop',
  online: true,
  created_at: '2026-12-01T00:00:00Z',
  last_seen: '2026-12-20T09:00:01Z',
  status: null,
  ...extra,
});

const legion = summary('legion', { status: laptopStatus });
const phone = summary('phone', { kind: 'phone', status: phoneStatus });
const browser = summary('browser', { kind: 'app' });
const yoga = summary('yoga', { online: false, last_seen: null });

describe('devices', () => {
  it('shows laptops and phones, online first, never "app" devices', () => {
    expect(toDevices([yoga, browser, phone, legion]).map((d) => d.id)).toEqual([
      'legion',
      'phone',
      'yoga',
    ]);
  });

  it("maps a laptop's report", () => {
    expect(toDevices([legion])[0]).toEqual({
      id: 'legion',
      name: 'legion',
      kind: 'laptop',
      online: true,
      battery: { percent: 82, charging: true },
      cpu_percent: 23.4,
      ram_percent: 56.2,
      uptime_s: 7200,
      last_seen: '2026-12-20T09:00:01Z',
    });
  });

  it("maps a phone's report: full counts as charging, no CPU numbers", () => {
    expect(toDevices([phone])[0]).toMatchObject({
      kind: 'phone',
      battery: { percent: 64, charging: true },
      cpu_percent: null,
      ram_percent: null,
    });
  });

  it('copes with a device that never reported', () => {
    expect(toDevices([yoga])[0]).toMatchObject({
      battery: null,
      cpu_percent: null,
      last_seen: '2026-12-01T00:00:00Z',
    });
  });
});

describe('location, processes and apps', () => {
  it("gives the phone's last place, or null", () => {
    expect(toLocation(phone)).toEqual({
      lat: 10.5,
      lng: 76.2,
      accuracy_m: 12,
      updated_at: '2026-12-20T08:59:00Z',
    });
    expect(
      toLocation(summary('phone', { kind: 'phone', status: { ...phoneStatus, location: null } })),
    ).toBeNull();
    expect(toLocation(legion)).toBeNull();
  });

  it('renames memory_mb to mem_mb', () => {
    expect(toProcess({ pid: 7, name: 'chrome.exe', cpu_percent: 3, memory_mb: 512 })).toEqual({
      pid: 7,
      name: 'chrome.exe',
      cpu_percent: 3,
      mem_mb: 512,
    });
  });

  it('lists the apps the laptop allows, from its last report', () => {
    expect(toApps(legion)).toEqual([
      { id: 'notepad', name: 'notepad' },
      { id: 'calculator', name: 'calculator' },
    ]);
    expect(toApps(phone)).toEqual([]);
  });
});

describe('actions', () => {
  it("turns the screens' requests into the hub's", () => {
    expect(toHubAction({ type: 'close_app', params: { pid: 42, name: 'chrome.exe' } })).toEqual({
      action: 'kill_process',
      pid: 42,
      name: 'chrome.exe',
    });
    expect(
      toHubAction({ type: 'open_app', params: { app_id: 'notepad', name: 'notepad' } }),
    ).toEqual({ action: 'open_app', app: 'notepad' });
    expect(toHubAction({ type: 'ring' })).toEqual({ action: 'ring_phone', seconds: RING_SECONDS });
  });

  it('refuses what the hub cannot do yet, or a request with missing parts', () => {
    expect(toHubAction({ type: 'lock' })).toBeNull();
    expect(toHubAction({ type: 'shutdown' })).toBeNull();
    expect(toHubAction({ type: 'scene', params: { scene: 'focus' } })).toBeNull();
    expect(toHubAction({ type: 'close_app', params: { pid: 42 } })).toBeNull();
    expect(unsupportedMessage({ type: 'lock' })).toBe(
      "Locking a laptop isn't in Nexus yet. It comes in a later version.",
    );
  });

  it('asks a clear question', () => {
    expect(
      describeAction('legion', { type: 'close_app', params: { pid: 1, name: 'chrome.exe' } }),
    ).toBe('Close chrome.exe on legion?');
  });

  it("maps the hub's answer: the question names the action, cancelled reads as failed", () => {
    const answer: ActionResponse = {
      action_id: 'a1',
      device_id: 'legion',
      action: 'kill_process',
      summary: 'Close chrome.exe (PID 42) on legion',
      state: 'needs_confirmation',
      message: 'Confirm within 60 s to run it',
      expires_at: '2026-12-20T09:01:00Z',
    };
    expect(toActionResult(answer)).toEqual({
      action_id: 'a1',
      status: 'needs_confirmation',
      message: 'Close chrome.exe (PID 42) on legion?',
    });
    expect(toActionResult({ ...answer, state: 'cancelled', message: 'Cancelled' }).status).toBe(
      'failed',
    );
    expect(toActionResult({ ...answer, state: 'done', message: 'Closed' })).toMatchObject({
      status: 'done',
      message: 'Closed',
    });
  });
});

describe('live messages', () => {
  it('sends only the devices that changed', () => {
    const events = eventsFor([legion, phone], {
      type: 'presence',
      device_id: 'phone',
      online: false,
      at: 'x',
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'device_status',
      data: { id: 'phone', online: false },
    });
  });

  it('reports a removed device, and never an "app" device', () => {
    expect(eventsFor([legion, yoga], { type: 'device_removed', device_id: 'yoga' })).toEqual([
      { type: 'device_removed', data: { id: 'yoga' } },
    ]);
    expect(eventsFor([], { type: 'device_added', device: browser })).toEqual([]);
  });

  it('passes action results on', () => {
    const events = eventsFor([], {
      type: 'action',
      by: 'owner',
      action_id: 'a1',
      device_id: 'phone',
      action: 'ring_phone',
      summary: 'Ring phone',
      state: 'done',
      message: 'Ringing for 60 s',
      expires_at: null,
    });
    expect(events).toEqual([
      {
        type: 'action_update',
        data: { action_id: 'a1', status: 'done', message: 'Ringing for 60 s' },
      },
    ]);
  });
});
