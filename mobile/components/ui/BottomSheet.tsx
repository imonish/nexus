import { X } from 'lucide-react-native';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, motion, radii, spacing, withAlpha } from '@/constants/theme';

import { AppText } from './AppText';
import { GlassSurface } from './GlassSurface';
import { PressableScale } from './PressableScale';

export type BottomSheetProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  /** When false, the backdrop, close button and back button do nothing (e.g. while saving). */
  dismissible?: boolean;
  children: ReactNode;
};

const ScrollToEnd = createContext<() => void>(() => {});

/** For a part that opens at the bottom of a sheet ("Are you sure?"): brings it into view. */
export const useScrollSheetToEnd = () => useContext(ScrollToEnd);

/**
 * Floating glass sheet that slides up from the bottom over a dimmed backdrop.
 * It uses a Modal, which is a separate window on Android, so the sheet uses
 * the solid fallback fill there instead of a blur.
 */
export function BottomSheet({
  visible,
  onClose,
  title,
  dismissible = true,
  children,
}: BottomSheetProps) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(0);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [scrollToEnd] = useState(() => () => scroll.current?.scrollToEnd({ animated: true }));

  // Mount as soon as `visible` turns true; unmount only after the exit animation.
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    if (!mounted) return;
    if (visible) {
      progress.set(withTiming(1, { duration: motion.slow }));
      return;
    }
    progress.set(withTiming(0, { duration: motion.base }));
    const timer = setTimeout(() => setMounted(false), motion.base);
    return () => clearTimeout(timer);
  }, [visible, mounted, progress]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.get()) * height }],
  }));

  const requestClose = () => {
    if (dismissible) onClose();
  };

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={requestClose}>
      {/* Android draws the keyboard over the app too, so both systems need the padding. */}
      <KeyboardAvoidingView style={styles.root} behavior="padding">
        <Animated.View style={[styles.backdrop, backdropStyle]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={requestClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheetWrap,
            {
              // Never under the clock and the camera, also when the keyboard pushes it up.
              marginTop: insets.top + spacing.sm,
              paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.xs,
            },
            sheetStyle,
          ]}>
          <GlassSurface
            radius={radii.sheet}
            strong
            blur={Platform.OS === 'ios'}
            style={[styles.sheet, { maxHeight: height - insets.top - spacing.xxl }]}>
            <View style={styles.handle} />
            {title ? (
              <View style={styles.header}>
                <AppText variant="title" accessibilityRole="header" style={styles.title}>
                  {title}
                </AppText>
                {dismissible ? (
                  <PressableScale
                    onPress={onClose}
                    hitSlop={6}
                    accessibilityLabel="Close"
                    style={styles.closeButton}>
                    <X size={18} color={colors.text} strokeWidth={2.4} />
                  </PressableScale>
                ) : null}
              </View>
            ) : null}
            {/* Tall content (forms) scrolls inside the sheet instead of running off-screen. */}
            <ScrollView
              ref={scroll}
              bounces={false}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              style={styles.scroll}>
              <ScrollToEnd.Provider value={scrollToEnd}>{children}</ScrollToEnd.Provider>
            </ScrollView>
          </GlassSurface>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.scrim,
  },
  sheetWrap: {
    // Gives way to the keyboard: a tall sheet gets shorter and its content scrolls.
    flexShrink: 1,
    paddingHorizontal: spacing.sm,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  scroll: {
    flexGrow: 0,
  },
  sheet: {
    flexShrink: 1,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 5,
    borderRadius: radii.pill,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    backgroundColor: withAlpha(colors.text, 0.2),
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  title: {
    flex: 1,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.glass.fillStrong,
  },
});
