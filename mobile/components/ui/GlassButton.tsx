import type { LucideIcon } from 'lucide-react-native';
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radii, spacing, touchTarget, withAlpha } from '@/constants/theme';

import { AppText } from './AppText';
import { GlassSurface } from './GlassSurface';
import { PressableScale } from './PressableScale';

export type GlassButtonVariant = 'primary' | 'glass' | 'danger';

export type GlassButtonProps = {
  label: string;
  onPress: () => void;
  variant?: GlassButtonVariant;
  icon?: LucideIcon;
  size?: 'md' | 'sm';
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  /** Pass false in lists: every live blur costs GPU time on each frame. */
  blur?: boolean;
  /** Spoken name when the visible label isn't enough, e.g. "Close Chrome" for a "Close" button. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
};

const FILL: Record<GlassButtonVariant, string | undefined> = {
  primary: withAlpha(colors.accent, 0.92),
  glass: undefined,
  danger: withAlpha(colors.danger, 0.9),
};

const HEIGHT = { md: 52, sm: 40 } as const;

/** Radius-999 button. Primary = blue, glass = neutral, danger = red. */
export function GlassButton({
  label,
  onPress,
  variant = 'glass',
  icon: Icon,
  size = 'md',
  loading = false,
  disabled = false,
  fullWidth = false,
  blur = true,
  accessibilityLabel,
  accessibilityHint,
  style,
}: GlassButtonProps) {
  const height = HEIGHT[size];
  const slop = Math.max(0, (touchTarget - height) / 2);
  const isDisabled = disabled || loading;

  // Solid green or red buttons get white text; plain glass ones use the normal text colour.
  const ink = variant === 'glass' ? colors.text : colors.onAccent;

  return (
    <PressableScale
      onPress={onPress}
      disabled={isDisabled}
      hitSlop={{ top: slop, bottom: slop }}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ busy: loading }}
      style={[fullWidth ? styles.fullWidth : styles.auto, style]}>
      <GlassSurface
        radius={radii.pill}
        blur={blur}
        fillColor={FILL[variant]}
        highlight={variant !== 'glass'}
        style={[
          styles.button,
          { height, paddingHorizontal: size === 'md' ? spacing.xxl : spacing.lg },
        ]}>
        <View style={styles.content}>
          {loading ? (
            <ActivityIndicator size="small" color={ink} />
          ) : Icon ? (
            <Icon size={size === 'md' ? 20 : 17} color={ink} strokeWidth={2.2} />
          ) : null}
          <AppText
            variant={size === 'md' ? 'headline' : 'subhead'}
            numberOfLines={1}
            style={{ color: ink }}>
            {label}
          </AppText>
        </View>
      </GlassSurface>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  fullWidth: { alignSelf: 'stretch' },
  auto: { alignSelf: 'flex-start' },
  button: {
    justifyContent: 'center',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
});
