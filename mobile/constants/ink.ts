/**
 * Text and line colours on top of the lion. Home does not use the theme's
 * colours: its sky is dark, except in Daylight while the sun is up.
 */
export type Ink = {
  text: string;
  dim: string;
  line: string;
  fill: string;
  /** Text on something filled with `text`, such as the scene that is on. */
  inverse: string;
  sheet: string;
  live: string;
  warn: string;
  danger: string;
};

export const nightInk: Ink = {
  text: '#F4F6FA',
  dim: 'rgba(244, 246, 250, 0.72)',
  line: 'rgba(255, 255, 255, 0.17)',
  fill: 'rgba(255, 255, 255, 0.08)',
  inverse: '#0B0E14',
  sheet: 'rgba(12, 18, 32, 0.85)',
  live: '#7FE0A8',
  warn: '#FFC46B',
  danger: '#FF8A85',
};

export const dayInk: Ink = {
  text: '#1A150E',
  dim: 'rgba(26, 21, 14, 0.77)',
  line: 'rgba(26, 21, 14, 0.14)',
  fill: 'rgba(26, 21, 14, 0.07)',
  inverse: '#FFFAF0',
  sheet: 'rgba(255, 250, 240, 0.90)',
  live: '#1F7A48',
  warn: '#8A5000',
  danger: '#B3261E',
};
