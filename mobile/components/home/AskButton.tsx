import { router } from 'expo-router';
import { Mic } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RoundGlassButton } from '@/components/ui';
import {
  CONTENT_MAX_WIDTH,
  SCREEN_PADDING,
  TAB_BAR_HEIGHT,
  tabBarBottomOffset,
} from '@/constants/layout';
import { spacing } from '@/constants/theme';

export const ASK_BUTTON_SIZE = 64;

/** Floating mic above the tab bar: the fastest way to ask Nexus something. */
export function AskButton() {
  const insets = useSafeAreaInsets();
  const bottom = tabBarBottomOffset(insets.bottom) + TAB_BAR_HEIGHT + spacing.lg;

  return (
    <View style={[styles.layer, { bottom }]}>
      <View style={styles.column}>
        <RoundGlassButton
          icon={Mic}
          size={ASK_BUTTON_SIZE}
          tone="accent"
          accessibilityLabel="Ask Nexus"
          accessibilityHint="Opens the assistant"
          onPress={() => router.navigate('/assistant')}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Lets touches pass through everywhere except the button itself.
  layer: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: SCREEN_PADDING,
    pointerEvents: 'box-none',
  },
  column: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
    alignItems: 'flex-end',
    pointerEvents: 'box-none',
  },
});
