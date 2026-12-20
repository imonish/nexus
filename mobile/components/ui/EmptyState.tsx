import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, spacing, toneColors, withAlpha, type Tone } from '@/constants/theme';

import { AppText } from './AppText';
import { GlassButton } from './GlassButton';
import { GlassSurface } from './GlassSurface';

export type EmptyStateProps = {
  icon: LucideIcon;
  title: string;
  message?: string;
  tone?: Tone;
  actionLabel?: string;
  onAction?: () => void;
  actionLoading?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** Centered icon + title + message (+ optional button). Used for empty lists and errors. */
export function EmptyState({
  icon: Icon,
  title,
  message,
  tone = 'neutral',
  actionLabel,
  onAction,
  actionLoading,
  style,
}: EmptyStateProps) {
  const color = toneColors[tone];
  return (
    <View style={[styles.container, style]}>
      <GlassSurface
        radius={32}
        blur={false}
        fillColor={tone === 'neutral' ? colors.wash : withAlpha(color, 0.14)}
        highlight
        style={styles.iconCircle}>
        <Icon size={28} color={color} strokeWidth={1.8} />
      </GlassSurface>
      <View style={styles.text}>
        <AppText variant="headline" align="center">
          {title}
        </AppText>
        {message ? (
          <AppText variant="footnote" tone="secondary" align="center">
            {message}
          </AppText>
        ) : null}
      </View>
      {actionLabel && onAction ? (
        <GlassButton label={actionLabel} onPress={onAction} size="sm" loading={actionLoading} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: spacing.lg,
    paddingVertical: spacing.xxxl,
    paddingHorizontal: spacing.xxl,
  },
  iconCircle: {
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    gap: spacing.xs,
    maxWidth: 320,
  },
});
