import { StyleSheet, Text, type StyleProp, type TextProps, type TextStyle } from 'react-native';

import { fontStyle } from '@/constants/fonts';
import { colors, typography, type TypeVariant } from '@/constants/theme';

export type TextTone =
  'primary' | 'secondary' | 'tertiary' | 'accent' | 'success' | 'warning' | 'danger';

const toneColor: Record<TextTone, string> = {
  primary: colors.text,
  secondary: colors.textSecondary,
  tertiary: colors.textTertiary,
  accent: colors.accent,
  success: colors.success,
  warning: colors.warning,
  danger: colors.danger,
};

export type AppTextProps = TextProps & {
  variant?: TypeVariant;
  tone?: TextTone;
  weight?: TextStyle['fontWeight'];
  align?: TextStyle['textAlign'];
};

/** All text in the app goes through this, so sizes and colours stay on the type scale. */
export function AppText({
  variant = 'body',
  tone = 'primary',
  weight,
  align,
  style,
  ...rest
}: AppTextProps) {
  const look = StyleSheet.flatten<StyleProp<TextStyle>>([
    typography[variant],
    { color: toneColor[tone] },
    weight ? { fontWeight: weight } : null,
    align ? { textAlign: align } : null,
    style,
  ]);
  return (
    <Text
      maxFontSizeMultiplier={variant === 'display' ? 1.2 : 1.6}
      style={[look, fontStyle(look?.fontWeight)]}
      {...rest}
    />
  );
}
