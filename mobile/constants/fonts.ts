import type { TextStyle } from 'react-native';

/**
 * Host Grotesk (SIL OFL 1.1), the app's one typeface. Android can't pick a
 * weight inside a custom font family, so each weight is a family of its own.
 */
export const fontFiles = {
  'HostGrotesk-Light': require('../assets/fonts/HostGrotesk-Light.ttf'),
  'HostGrotesk-Regular': require('../assets/fonts/HostGrotesk-Regular.ttf'),
  'HostGrotesk-Medium': require('../assets/fonts/HostGrotesk-Medium.ttf'),
  'HostGrotesk-SemiBold': require('../assets/fonts/HostGrotesk-SemiBold.ttf'),
};

export type FontFamily = keyof typeof fontFiles;

const NAMED: Record<string, number> = { normal: 400, bold: 700 };

/** '600' → 'HostGrotesk-SemiBold'. In-between weights go to the nearest one we have. */
export function fontFamilyFor(weight: TextStyle['fontWeight']): FontFamily {
  const value = NAMED[String(weight)] ?? (Number(weight) || 400);
  if (value < 350) return 'HostGrotesk-Light';
  if (value < 450) return 'HostGrotesk-Regular';
  if (value < 550) return 'HostGrotesk-Medium';
  return 'HostGrotesk-SemiBold';
}

/**
 * The style for a weight. `fontWeight` must go back to normal, or Android
 * would thicken a font that is already bold.
 */
export function fontStyle(weight: TextStyle['fontWeight'] = '400') {
  return { fontFamily: fontFamilyFor(weight), fontWeight: 'normal' } as const;
}
