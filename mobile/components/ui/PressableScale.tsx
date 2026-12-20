import type { ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { motion } from '@/constants/theme';
import { tapHaptic } from '@/lib/haptics';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export type PressableScaleProps = Omit<PressableProps, 'style' | 'children'> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** How small the element gets while pressed (0.92 for buttons). */
  scaleTo?: number;
  /** Light haptic on press-in. */
  haptic?: boolean;
};

/**
 * A Pressable that shrinks a little and gives a light haptic when pressed.
 * With the system "reduce motion" setting on, it does not scale.
 */
export function PressableScale({
  children,
  style,
  scaleTo = motion.pressedScale,
  haptic = true,
  disabled,
  onPressIn,
  onPressOut,
  accessibilityRole = 'button',
  accessibilityState,
  ...rest
}: PressableScaleProps) {
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  return (
    <AnimatedPressable
      accessibilityRole={accessibilityRole}
      accessibilityState={{ disabled: !!disabled, ...accessibilityState }}
      disabled={disabled}
      onPressIn={(event) => {
        if (!reduceMotion) scale.set(withTiming(scaleTo, { duration: motion.press }));
        if (haptic) tapHaptic();
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        scale.set(withTiming(1, { duration: motion.fast }));
        onPressOut?.(event);
      }}
      style={[style, animatedStyle, disabled ? styles.disabled : null]}
      {...rest}>
      {children}
    </AnimatedPressable>
  );
}

const styles = {
  disabled: { opacity: 0.45 },
} as const;
