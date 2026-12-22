import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import {
  colors,
  radii,
  spacing,
  toneColors,
  touchTarget,
  withAlpha,
  type Tone,
} from '@/constants/theme';

import { AppText } from './AppText';
import { GlassSurface } from './GlassSurface';
import { PressableScale } from './PressableScale';

export type GlassPillProps = {
  label: string;
  icon?: LucideIcon;
  tone?: Tone;
  /** Bright white pill with blue text, for a selected chip. */
  selected?: boolean;
  size?: 'sm' | 'md';
  /** Real blur. Only worth it when the pill sits directly on the background. */
  blur?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
};

const HEIGHT = { sm: 26, md: 36 } as const;

/** Radius-999 pill: status badges, chips and small actions. */
export function GlassPill({
  label,
  icon: Icon,
  tone = 'neutral',
  selected = false,
  size = 'md',
  blur = false,
  onPress,
  disabled,
  accessibilityLabel,
  accessibilityHint,
  style,
}: GlassPillProps) {
  const height = HEIGHT[size];
  const toneColor = toneColors[tone];

  let fillColor: string | undefined;
  let textColor: string = toneColor;
  if (selected) {
    fillColor = colors.glass.selected;
    textColor = colors.accent;
  } else if (tone !== 'neutral') {
    fillColor = withAlpha(toneColor, 0.16);
  } else if (!blur) {
    fillColor = colors.glass.fillStrong;
  }

  const pill = (
    <GlassSurface
      radius={radii.pill}
      blur={blur}
      fillColor={fillColor}
      style={[
        styles.pill,
        { height, paddingHorizontal: size === 'sm' ? spacing.sm + 2 : spacing.lg },
        onPress ? null : style,
      ]}>
      <View style={styles.content}>
        {Icon ? (
          <Icon
            size={size === 'sm' ? 12 : 16}
            color={textColor}
            strokeWidth={2.2}
            style={styles.icon}
          />
        ) : null}
        <AppText
          variant={size === 'sm' ? 'caption' : 'subhead'}
          style={[styles.label, { color: textColor }]}
          numberOfLines={1}>
          {label}
        </AppText>
      </View>
    </GlassSurface>
  );

  if (!onPress) {
    return (
      <View accessible accessibilityLabel={accessibilityLabel ?? label} style={styles.fit}>
        {pill}
      </View>
    );
  }

  const slop = Math.max(0, (touchTarget - height) / 2);
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      hitSlop={{ top: slop, bottom: slop, left: 4, right: 4 }}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected }}
      style={style}>
      {pill}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  pill: {
    justifyContent: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  // A long label ends in "…" inside the pill instead of running over its edge.
  fit: {
    maxWidth: '100%',
  },
  label: {
    flexShrink: 1,
  },
  icon: {
    flexShrink: 0,
  },
});
