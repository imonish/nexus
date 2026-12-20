import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TAB_BAR_HEIGHT, tabBarBottomOffset } from '@/constants/layout';
import { spacing } from '@/constants/theme';

/**
 * The tab bar floats over the screens, so scrollable content needs this much
 * bottom padding for its last item to clear the bar.
 */
export function useTabBarSpace(): number {
  const insets = useSafeAreaInsets();
  return TAB_BAR_HEIGHT + tabBarBottomOffset(insets.bottom) + spacing.xxl;
}
