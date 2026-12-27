import { create } from 'zustand';

import { readPreference, writePreference } from '@/lib/preferences';

import type { LionView } from './messages';

const VIEW_KEY = 'nexus.lion.view';
const MOTION_KEY = 'nexus.lion.motion';
const STARTS_KEY = 'nexus.lion.starts';

/** After this many starts in a row that never finished, the phone gets the still picture. */
const MAX_BAD_STARTS = 2;

export type LionMotion = 'live' | 'still';

export const LION_VIEWS: readonly { id: LionView; name: string; description: string }[] = [
  { id: 'a', name: 'Eye to eye', description: 'A night portrait, with your devices side by side' },
  { id: 'b', name: 'Daylight', description: 'Big rows under a sun that follows your clock' },
  { id: 'c', name: 'Points of light', description: 'Tap a device and the lion forms its number' },
];

type LionState = {
  view: LionView;
  setView: (view: LionView) => void;
  /** The live 3D lion, or a still picture that costs no battery. */
  motion: LionMotion;
  setMotion: (motion: LionMotion) => void;
  /** The last quick scene that ran. It colours the light until the app closes. */
  scene: string | null;
  setScene: (scene: string | null) => void;
  /** True when Home's sky is bright, so the text on it must be dark. */
  day: boolean;
  setDay: (day: boolean) => void;
};

function savedView(): LionView {
  const value = readPreference(VIEW_KEY);
  return value === 'b' || value === 'c' ? value : 'a';
}

export const useLion = create<LionState>()((set) => ({
  view: savedView(),
  setView: (view) => {
    writePreference(VIEW_KEY, view);
    set({ view, scene: null, day: false });
  },
  motion: readPreference(MOTION_KEY) === 'still' ? 'still' : 'live',
  setMotion: (motion) => {
    writePreference(MOTION_KEY, motion);
    writePreference(STARTS_KEY, '0');
    set(motion === 'still' ? { motion, day: false } : { motion });
  },
  scene: null,
  setScene: (scene) => set({ scene }),
  day: false,
  setDay: (day) => set({ day }),
}));

/**
 * A safety net. Live 3D is heavy, and a phone that freezes on Home could not
 * be used to switch it off. So each start is counted before the lion loads and
 * cleared once it runs; too many unfinished starts mean "use the picture".
 * Returns false when the lion should not be started.
 */
export function beginLionStart(): boolean {
  const bad = Number(readPreference(STARTS_KEY)) || 0;
  if (bad >= MAX_BAD_STARTS) {
    useLion.getState().setMotion('still');
    return false;
  }
  writePreference(STARTS_KEY, String(bad + 1));
  return true;
}

/** The lion runs, or was closed on purpose: this start was fine. */
export function endLionStart(): void {
  writePreference(STARTS_KEY, '0');
}
