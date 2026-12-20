import type { LucideIcon } from 'lucide-react-native';
import type { GestureResponderEvent, StyleProp, ViewStyle } from 'react-native';
import { StyleSheet } from 'react-native';

import { colors, withAlpha } from '@/constants/theme';

import { GlassSurface } from './GlassSurface';
import { PressableScale } from './PressableScale';

export type RoundGlassButtonProps = {
  icon: LucideIcon;
  /** Required: an icon-only button needs a spoken name for screen readers. */
  accessibilityLabel: string;
  onPress?: () => void;
  onLongPress?: () => void;
  onPressIn?: (event: GestureResponderEvent) => void;
  onPressOut?: (event: GestureResponderEvent) => void;
  /** 48–64 px. */
  size?: number;
  tone?: 'glass' | 'accent' | 'danger';
  /** Blur when floating directly over the background (e.g. the Home mic). */
  blur?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
};

/** Round glass action button with a bright top highlight. Press: scale 0.92 + haptic. */
export function RoundGlassButton({
  icon: Icon,
  accessibilityLabel,
  onPress,
  onLongPress,
  onPressIn,
  onPressOut,
  size = 56,
  tone = 'glass',
  blur = true,
  disabled,
  accessibilityHint,
  style,
}: RoundGlassButtonProps) {
  const fillColor =
    tone === 'accent'
      ? withAlpha(colors.accent, 0.9)
      : tone === 'danger'
        ? withAlpha(colors.danger, 0.9)
        : undefined;

  return (
    <PressableScale
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      style={style}>
      <GlassSurface
        radius={size / 2}
        blur={blur}
        fillColor={fillColor}
        highlight
        style={[styles.circle, { width: size, height: size }]}>
        <Icon
          size={Math.round(size * 0.4)}
          color={tone === 'glass' ? colors.text : colors.onAccent}
          strokeWidth={2}
        />
      </GlassSurface>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
