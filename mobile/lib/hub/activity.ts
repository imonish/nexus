// The hub's audit log -> the rows of the Activity screen. The hub writes for a log file
// ("Close chrome.exe (PID 42) on legion (confirmed): Closed chrome.exe (PID 42)"); here it
// becomes something a person reads at a glance ("Closed Chrome"). Pure functions, tested in
// __tests__/activity.test.ts.

import type { AuditEntry, AuditStatus, Page } from '@/lib/api/types';
import { friendlyProcessName } from '@/lib/processes';

import type { ActionEntry } from './types';

const STATUS: Record<string, AuditStatus> = {
  ok: 'done',
  error: 'failed',
  offline: 'failed',
  pending: 'needs_confirmation',
  refused: 'refused',
  cancelled: 'cancelled',
  expired: 'expired',
};

const PAST: Record<string, string> = {
  Close: 'Closed',
  Open: 'Opened',
  Ring: 'Rang',
  Run: 'Ran',
};

/** The hub's short reasons, in words. Every longer one is already a sentence. */
const REASONS: Record<string, string> = {
  protected: 'Windows needs it, so Nexus never closes it',
};

function sentence(text: string): string {
  const words = REASONS[text] ?? text;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Who asked: this app, someone with the owner's key, or another paired device. */
function who(actor: string, ownId: string | null): string {
  if (actor === ownId) return 'You';
  return actor === 'owner' ? 'Owner key' : actor;
}

/** "Close chrome.exe (PID 42) on legion (confirmed)" -> "Close Chrome". */
function whatWasAsked(summary: string, deviceId: string | null): string {
  const asked = summary.replace(/ \(confirmed\)$/, '');
  const onDevice = ` on ${deviceId}`;
  return (asked.endsWith(onDevice) ? asked.slice(0, -onDevice.length) : asked)
    .replace(/^Close (.+) \(PID \d+\)$/, (_, name: string) => `Close ${friendlyProcessName(name)}`)
    .replace(/^(Ring .+) for \d+ s$/, '$1');
}

function actionOnDevice(entry: ActionEntry): Pick<AuditEntry, 'action' | 'note'> {
  const cut = entry.detail.indexOf(': ');
  const summary = cut < 0 ? entry.detail : entry.detail.slice(0, cut);
  const message = cut < 0 ? '' : entry.detail.slice(cut + 2);
  const asked = whatWasAsked(summary, entry.device_id);
  if (entry.result === 'ok') {
    const [verb, ...rest] = asked.split(' ');
    return {
      action: [PAST[verb] ?? verb, ...rest].join(' '),
      // "Opened notepad" says it all; a scene did several things.
      note: entry.action === 'action.run_scene' ? sentence(message) : undefined,
    };
  }
  if (entry.result === 'offline') return { action: asked, note: 'It was offline' };
  return { action: asked, note: message ? sentence(message) : undefined };
}

function describe(entry: ActionEntry): Pick<AuditEntry, 'action' | 'note'> {
  switch (entry.action) {
    case 'device.registered':
      return { action: `Paired ${entry.device_id}` };
    case 'device.repaired':
      return { action: `Paired ${entry.device_id} again` };
    case 'device.removed':
      return { action: `Removed ${entry.device_id}` };
    case 'agent.refused':
      // Anyone can claim any name, so say that it is only a claim.
      return {
        action: `Kept out a device calling itself “${entry.actor}”`,
        note: sentence(entry.detail),
      };
    case 'music.play':
    case 'music.pause': {
      const asked = entry.action === 'music.play' ? 'Play music' : 'Pause the music';
      return entry.result === 'ok'
        ? { action: entry.detail }
        : { action: asked, note: sentence(entry.detail) };
    }
    default:
      return entry.action.startsWith('action.')
        ? actionOnDevice(entry)
        : { action: entry.detail || entry.action };
  }
}

export function toAuditEntry(entry: ActionEntry, ownId: string | null): AuditEntry {
  return {
    id: String(entry.id),
    at: entry.at,
    // Pairing rows name the device in their title already.
    device_name: entry.action.startsWith('device.') ? null : entry.device_id,
    by: entry.action === 'agent.refused' ? null : who(entry.actor, ownId),
    status: STATUS[entry.result] ?? 'done',
    ...describe(entry),
  };
}

/** One page. The next one starts below the oldest id of this one. */
export function toAuditPage(
  entries: ActionEntry[],
  limit: number,
  ownId: string | null,
): Page<AuditEntry> {
  const oldest = entries.at(-1);
  return {
    items: entries.map((entry) => toAuditEntry(entry, ownId)),
    next_cursor: oldest && entries.length === limit ? String(oldest.id) : null,
  };
}
