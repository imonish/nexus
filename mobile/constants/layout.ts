import { spacing } from './theme';

/** Height of the floating glass tab bar. */
export const TAB_BAR_HEIGHT = 64;
export const TAB_BAR_MAX_WIDTH = 480;
/** Side padding of every screen. */
export const SCREEN_PADDING = spacing.lg;
/** On tablets and the web, content stays readable instead of stretching. */
export const CONTENT_MAX_WIDTH = 640;

/** Gap between the bottom of the screen (or the gesture bar) and the tab bar. */
export function tabBarBottomOffset(safeAreaBottom: number): number {
  return Math.max(safeAreaBottom, spacing.md);
}
