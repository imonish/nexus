import type { ReactNode } from 'react';
import type { LayoutChangeEvent } from 'react-native';

import type { Device } from '@/lib/api/types';

/** What each of the three Home views gets. They only lay things out; the data is the same. */
export type HomeViewProps = {
  greeting: string;
  /** "All three devices are awake." */
  summary: string;
  devices: Device[];
  now: Date;
  /** This phone's own device id, or null in demo mode. */
  ownId: string | null;
  openDevice: (id: string) => void;
  /** The quick scenes, or what went wrong while loading. */
  children: ReactNode;
  /** Free space at the bottom for the tab bar. */
  bottomSpace: number;
  /** Tells the lion where this view's panel starts. */
  onPanelLayout: (event: LayoutChangeEvent) => void;
};
