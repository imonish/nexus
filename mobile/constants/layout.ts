import { spacing } from './theme';

/** Height of the floating tab bar and of the round mic beside it. */
export const TAB_BAR_HEIGHT = 62;
export const TAB_BAR_MAX_WIDTH = 480;
/** Side padding of every screen. */
export const SCREEN_PADDING = spacing.lg;
/** Side padding of Home, where text sits straight on the lion. */
export const HOME_PADDING = 18;
/** On tablets and the web, content stays readable instead of stretching. */
export const CONTENT_MAX_WIDTH = 640;

/** Gap between the bottom of the screen (or the gesture bar) and the tab bar. */
export function tabBarBottomOffset(safeAreaBottom: number): number {
  return Math.max(safeAreaBottom, spacing.md);
}
