import type { StyleProp, ViewStyle } from 'react-native';

import type { Location } from '@/lib/api/types';

export type PhoneMapProps = {
  location: Location;
  /** e.g. "My phone", for the screen-reader label. */
  name: string;
  style?: StyleProp<ViewStyle>;
};

/** Zoom so the accuracy circle fills about a third of the map. */
export function zoomFor(accuracyM: number): number {
  return Math.max(0.004, (accuracyM / 111_000) * 6);
}
