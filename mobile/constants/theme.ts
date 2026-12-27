import { Platform, type TextStyle } from 'react-native';

import { themes } from './themes';
import { readSavedTheme } from '@/lib/themePreference';

/**
 * Design tokens. Every colour, radius, spacing and text size in the app comes
 * from here. The colours come from the theme picked in More > Appearance
 * (see `themes.ts`); it is read once at start-up, before any screen is drawn.
 */
export const activeTheme = themes[readSavedTheme()];

export const colors = activeTheme.colors;

/** Light themes use light blurs, a dark status bar and a light keyboard; Forest night the opposite. */
export const appearance = activeTheme.appearance;

/** Semantic colour roles used by badges, dots, bars and buttons. */
export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export const toneColors: Record<Tone, string> = {
  neutral: colors.text,
  accent: colors.accent,
  success: colors.success,
  warning: colors.warning,
  danger: colors.danger,
};

/**
 * The soft colour glows behind the content. They are static (never animated).
 * Position and size are fractions of the screen; colour and opacity are kept
 * apart because SVG gradients take them separately.
 */
export const glows = activeTheme.glows;

export const radii = {
  card: 28,
  sheet: 32,
  control: 16,
  pill: 999,
} as const;

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

/** Motion is short and smooth (200–300 ms). */
export const motion = {
  press: 120,
  fast: 200,
  base: 250,
  slow: 300,
  pressedScale: 0.92,
} as const;

/** Minimum touch target size (44 × 44). */
export const touchTarget = 44;

export const blurIntensity = 40;

/**
 * Android only blurs efficiently from Android 12 (API 31). Older Android phones
 * get the more opaque fallback fill instead of a blur, and so does the Lion theme,
 * which has no blur in its design.
 */
export const supportsBlur =
  activeTheme.blur &&
  (Platform.OS !== 'android' || (typeof Platform.Version === 'number' && Platform.Version >= 31));

export type TypeVariant =
  | 'display'
  | 'stat'
  | 'largeTitle'
  | 'title'
  | 'headline'
  | 'body'
  | 'callout'
  | 'subhead'
  | 'footnote'
  | 'caption';

/** Host Grotesk (see `fonts.ts`; AppText turns the weight into a font). Big numbers are huge and thin. */
export const typography = {
  display: {
    fontSize: 64,
    lineHeight: 70,
    fontWeight: '300',
    letterSpacing: -3,
    fontVariant: ['tabular-nums'],
  },
  /** Medium numbers in stat rows (kcal, ₹, counts). */
  stat: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '300',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '500', letterSpacing: -0.9 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '500', letterSpacing: -0.3 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 17, lineHeight: 22, fontWeight: '400' },
  callout: { fontSize: 16, lineHeight: 21, fontWeight: '400' },
  subhead: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500', letterSpacing: 0.2 },
} satisfies Record<TypeVariant, TextStyle>;

/** '#FF9F0A' + 0.2 → 'rgba(255, 159, 10, 0.2)'. Only accepts 6-digit hex colours. */
export function withAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
