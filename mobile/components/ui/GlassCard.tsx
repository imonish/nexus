import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { radii, spacing } from '@/constants/theme';

import { GlassSurface } from './GlassSurface';
import { PressableScale } from './PressableScale';

export type GlassCardProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  padding?: number;
  /** Makes the whole card tappable (with press scale + haptic). */
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

/** Glass card: blur + 7% white fill, 1 px border, lighter top edge, radius 28. */
export function GlassCard({
  children,
  style,
  padding = spacing.xl,
  onPress,
  accessibilityLabel,
  accessibilityHint,
}: GlassCardProps) {
  const card = (
    <GlassSurface
      radius={radii.card}
      style={[{ padding }, style]}
      accessible={!onPress && accessibilityLabel ? true : undefined}
      accessibilityLabel={onPress ? undefined : accessibilityLabel}>
      {children}
    </GlassSurface>
  );

  if (!onPress) return card;

  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.98}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}>
      {card}
    </PressableScale>
  );
}
