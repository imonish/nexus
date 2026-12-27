/**
 * The looks the user can pick in More > Appearance. Lion is the app's own look;
 * the other five came from style prompts (frosted glass, soft light, calm colours).
 * Every theme has exactly the same keys, so screens never need to know which
 * one is active: they just read `colors.text`, `colors.accent` and so on.
 */

export type ThemeId = 'lion' | 'mint' | 'sky' | 'pearl' | 'lagoon' | 'forest';

export type Glow = {
  id: string;
  color: string;
  opacity: number;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
};

export type Palette = {
  background: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  accent: string;
  warning: string;
  danger: string;
  success: string;
  neutral: string;
  white: string;
  onAccent: string;
  wash: string;
  hairline: string;
  scrim: string;
  shadow: string;
  glass: {
    fill: string;
    fillStrong: string;
    fallback: string;
    fallbackStrong: string;
    border: string;
    sheen: string;
    sheenStrong: string;
    selected: string;
    track: string;
  };
};

export type Theme = {
  id: ThemeId;
  name: string;
  description: string;
  /** Three colours for the little preview dot in the picker. */
  swatch: readonly [string, string, string];
  colors: Palette;
  glows: readonly Glow[];
  /** The picture behind the glass, and whether glass really blurs it (blur costs GPU time). */
  backdrop: 'lion' | 'bolt';
  blur: boolean;
  appearance: {
    blurTint: 'light' | 'dark';
    statusBar: 'light' | 'dark';
    keyboard: 'light' | 'dark';
  };
};

const LIGHT = { blurTint: 'light', statusBar: 'dark', keyboard: 'light' } as const;
const DARK = { blurTint: 'dark', statusBar: 'light', keyboard: 'dark' } as const;

/** White frosted glass shared by the light themes. */
const lightGlass = (fallbackStrong: string, track: string) => ({
  fill: 'rgba(255, 255, 255, 0.55)',
  fillStrong: 'rgba(255, 255, 255, 0.72)',
  fallback: 'rgba(255, 255, 255, 0.78)',
  fallbackStrong,
  border: 'rgba(255, 255, 255, 0.90)',
  sheen: 'rgba(255, 255, 255, 0.50)',
  sheenStrong: 'rgba(255, 255, 255, 0.38)',
  selected: '#FFFFFF',
  track,
});

/** Builds the text, line and shadow shades from one dark "ink" colour (r, g, b). */
const ink = (r: number, g: number, b: number) => ({
  text: `rgb(${r}, ${g}, ${b})`,
  textSecondary: `rgba(${r}, ${g}, ${b}, 0.62)`,
  textTertiary: `rgba(${r}, ${g}, ${b}, 0.40)`,
  hairline: `rgba(${r}, ${g}, ${b}, 0.10)`,
  track: `rgba(${r}, ${g}, ${b}, 0.10)`,
});

const mintInk = ink(22, 48, 31);
const skyInk = ink(18, 35, 61);
const pearlInk = ink(28, 28, 30);
const lagoonInk = ink(14, 44, 52);

export const themes: Record<ThemeId, Theme> = {
  lion: {
    id: 'lion',
    name: 'Lion',
    description: 'Night black with a warm amber light',
    swatch: ['#05070B', '#22406B', '#FFB45E'],
    colors: {
      background: '#05070B',
      text: '#F4F6FA',
      textSecondary: 'rgba(244, 246, 250, 0.72)',
      textTertiary: 'rgba(244, 246, 250, 0.55)',
      accent: '#FFB45E',
      warning: '#FF8F4D',
      danger: '#FF6B6B',
      success: '#7FE0A8',
      neutral: '#8E98A8',
      white: '#FFFFFF',
      onAccent: '#1B0F02',
      wash: 'rgba(255, 255, 255, 0.07)',
      hairline: 'rgba(255, 255, 255, 0.12)',
      scrim: 'rgba(2, 4, 8, 0.80)',
      shadow: 'rgba(0, 0, 0, 0.30)',
      glass: {
        fill: 'rgba(255, 255, 255, 0.08)',
        fillStrong: 'rgba(255, 255, 255, 0.13)',
        fallback: 'rgba(22, 27, 38, 0.86)',
        fallbackStrong: 'rgba(16, 20, 29, 0.97)',
        border: 'rgba(255, 255, 255, 0.09)',
        sheen: 'rgba(255, 255, 255, 0.03)',
        sheenStrong: 'rgba(255, 255, 255, 0.06)',
        selected: 'rgba(255, 255, 255, 0.13)',
        track: 'rgba(255, 255, 255, 0.16)',
      },
    },
    glows: [],
    backdrop: 'lion',
    blur: false,
    appearance: DARK,
  },
  mint: {
    id: 'mint',
    name: 'Mint',
    description: 'Soft green, calm and reassuring',
    swatch: ['#E7F4EC', '#8FD9B0', '#2E9D6B'],
    colors: {
      background: '#E7F4EC',
      ...mintInk,
      accent: '#2E9D6B',
      warning: '#D97F00',
      danger: '#E5484D',
      success: '#21A35A',
      neutral: '#6B8576',
      white: '#FFFFFF',
      onAccent: '#FFFFFF',
      wash: 'rgba(46, 157, 107, 0.10)',
      scrim: 'rgba(16, 38, 26, 0.32)',
      shadow: 'rgba(30, 80, 52, 0.16)',
      glass: lightGlass('rgba(250, 253, 251, 0.96)', mintInk.track),
    },
    glows: [
      { id: 'mint', color: '#8FD9B0', opacity: 0.75, cx: 0.08, cy: 0.1, rx: 0.85, ry: 0.42 },
      { id: 'lime', color: '#C6EBA6', opacity: 0.65, cx: 1.0, cy: 0.42, rx: 0.8, ry: 0.4 },
      { id: 'aqua', color: '#9EE0CF', opacity: 0.6, cx: 0.02, cy: 0.8, rx: 0.75, ry: 0.36 },
      { id: 'sage', color: '#DDEFC0', opacity: 0.55, cx: 0.88, cy: 1.02, rx: 0.8, ry: 0.36 },
    ],
    backdrop: 'bolt',
    blur: true,
    appearance: LIGHT,
  },
  sky: {
    id: 'sky',
    name: 'Sky',
    description: 'Cool blues and whites, airy',
    swatch: ['#EAF2FC', '#9CC4F5', '#2F7CF6'],
    colors: {
      background: '#EAF2FC',
      ...skyInk,
      accent: '#2F7CF6',
      warning: '#D97F00',
      danger: '#E5484D',
      success: '#1E9E5A',
      neutral: '#6A7C96',
      white: '#FFFFFF',
      onAccent: '#FFFFFF',
      wash: 'rgba(47, 124, 246, 0.10)',
      scrim: 'rgba(14, 28, 52, 0.32)',
      shadow: 'rgba(30, 60, 110, 0.16)',
      glass: lightGlass('rgba(250, 252, 255, 0.96)', skyInk.track),
    },
    glows: [
      { id: 'blue', color: '#9CC4F5', opacity: 0.75, cx: 0.1, cy: 0.08, rx: 0.85, ry: 0.42 },
      { id: 'ice', color: '#CFE3FA', opacity: 0.7, cx: 1.0, cy: 0.4, rx: 0.8, ry: 0.4 },
      { id: 'periwinkle', color: '#B7C4F7', opacity: 0.55, cx: 0.02, cy: 0.82, rx: 0.75, ry: 0.36 },
      { id: 'cloud', color: '#E3EEFB', opacity: 0.6, cx: 0.9, cy: 1.02, rx: 0.8, ry: 0.36 },
    ],
    backdrop: 'bolt',
    blur: true,
    appearance: LIGHT,
  },
  pearl: {
    id: 'pearl',
    name: 'Pearl',
    description: 'Clean whites and light greys, professional',
    swatch: ['#F2F3F5', '#D9DCE1', '#2C2C2E'],
    colors: {
      background: '#F2F3F5',
      ...pearlInk,
      accent: '#2C2C2E',
      warning: '#C77700',
      danger: '#E0393E',
      success: '#1F9D55',
      neutral: '#7C7F86',
      white: '#FFFFFF',
      onAccent: '#FFFFFF',
      wash: 'rgba(28, 28, 30, 0.06)',
      scrim: 'rgba(20, 20, 22, 0.30)',
      shadow: 'rgba(20, 20, 30, 0.12)',
      glass: lightGlass('rgba(252, 252, 253, 0.96)', pearlInk.track),
    },
    glows: [
      { id: 'silver', color: '#D9DCE1', opacity: 0.8, cx: 0.1, cy: 0.08, rx: 0.85, ry: 0.42 },
      { id: 'white', color: '#FFFFFF', opacity: 0.9, cx: 1.0, cy: 0.38, rx: 0.8, ry: 0.4 },
      { id: 'mist', color: '#E4E6EA', opacity: 0.7, cx: 0.02, cy: 0.8, rx: 0.75, ry: 0.36 },
      { id: 'pearl', color: '#ECEDEF', opacity: 0.7, cx: 0.9, cy: 1.02, rx: 0.8, ry: 0.36 },
    ],
    backdrop: 'bolt',
    blur: true,
    appearance: LIGHT,
  },
  lagoon: {
    id: 'lagoon',
    name: 'Lagoon',
    description: 'Blues and greens, fresh and sleek',
    swatch: ['#E3F2F3', '#8FD3E0', '#1593A3'],
    colors: {
      background: '#E3F2F3',
      ...lagoonInk,
      accent: '#1593A3',
      warning: '#D97F00',
      danger: '#E5484D',
      success: '#1FA05E',
      neutral: '#668A90',
      white: '#FFFFFF',
      onAccent: '#FFFFFF',
      wash: 'rgba(21, 147, 163, 0.10)',
      scrim: 'rgba(10, 36, 42, 0.32)',
      shadow: 'rgba(16, 70, 82, 0.16)',
      glass: lightGlass('rgba(250, 253, 253, 0.96)', lagoonInk.track),
    },
    glows: [
      { id: 'sea', color: '#8FD3E0', opacity: 0.75, cx: 0.08, cy: 0.1, rx: 0.85, ry: 0.42 },
      { id: 'leaf', color: '#A8E3C0', opacity: 0.6, cx: 1.0, cy: 0.42, rx: 0.8, ry: 0.4 },
      { id: 'blue', color: '#A9C9F2', opacity: 0.55, cx: 0.02, cy: 0.8, rx: 0.75, ry: 0.36 },
      { id: 'foam', color: '#D3F0EA', opacity: 0.6, cx: 0.88, cy: 1.02, rx: 0.8, ry: 0.36 },
    ],
    backdrop: 'bolt',
    blur: true,
    appearance: LIGHT,
  },
  forest: {
    id: 'forest',
    name: 'Forest night',
    description: 'Dark green and black, sleek',
    swatch: ['#070B09', '#164D33', '#3DD68C'],
    colors: {
      background: '#060A08',
      text: '#FFFFFF',
      textSecondary: 'rgba(235, 245, 238, 0.62)',
      textTertiary: 'rgba(235, 245, 238, 0.38)',
      accent: '#34C77B',
      warning: '#FF9F0A',
      danger: '#FF5A5F',
      success: '#30D158',
      neutral: '#8A9A90',
      white: '#FFFFFF',
      onAccent: '#04130B',
      wash: 'rgba(255, 255, 255, 0.07)',
      hairline: 'rgba(255, 255, 255, 0.10)',
      scrim: 'rgba(0, 0, 0, 0.6)',
      shadow: 'rgba(0, 0, 0, 0.45)',
      glass: {
        fill: 'rgba(255, 255, 255, 0.07)',
        fillStrong: 'rgba(30, 40, 34, 0.55)',
        fallback: 'rgba(24, 30, 27, 0.78)',
        fallbackStrong: 'rgba(20, 26, 23, 0.96)',
        border: 'rgba(255, 255, 255, 0.12)',
        sheen: 'rgba(255, 255, 255, 0.10)',
        sheenStrong: 'rgba(255, 255, 255, 0.22)',
        selected: 'rgba(255, 255, 255, 0.18)',
        track: 'rgba(255, 255, 255, 0.12)',
      },
    },
    glows: [
      { id: 'pine', color: '#164D33', opacity: 0.9, cx: 0.08, cy: 0.1, rx: 0.85, ry: 0.42 },
      { id: 'moss', color: '#1F6B45', opacity: 0.55, cx: 1.0, cy: 0.42, rx: 0.8, ry: 0.4 },
      { id: 'deep', color: '#0E3A2A', opacity: 0.8, cx: 0.02, cy: 0.8, rx: 0.75, ry: 0.36 },
      { id: 'glow', color: '#2A8A5A', opacity: 0.35, cx: 0.88, cy: 1.02, rx: 0.8, ry: 0.36 },
    ],
    backdrop: 'bolt',
    blur: true,
    appearance: DARK,
  },
};

export const THEME_ORDER: readonly ThemeId[] = ['lion', 'mint', 'sky', 'pearl', 'lagoon', 'forest'];
export const DEFAULT_THEME: ThemeId = 'lion';

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && value in themes;
}
