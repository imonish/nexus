import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, type TextTone } from '@/components/ui';
import { colors, spacing, toneColors, touchTarget, withAlpha, type Tone } from '@/constants/theme';
import { tapHaptic } from '@/lib/haptics';

export type ListRowProps = {
  title: string;
  /** e.g. `danger` for "Unpair this phone". */
  titleTone?: TextTone;
  subtitle?: string;
  icon?: LucideIcon;
  iconTone?: Tone;
  /** Right side: a pill, a value, a spinner… */
  right?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityHint?: string;
};

/** A row inside a grouped glass card: tinted icon, title, subtitle, accessory. */
export function ListRow({
  title,
  titleTone = 'primary',
  subtitle,
  icon: Icon,
  iconTone = 'accent',
  right,
  onPress,
  disabled,
  accessibilityHint,
}: ListRowProps) {
  const color = toneColors[iconTone];
  const content = (
    <>
      {Icon ? (
        <View style={[styles.icon, { backgroundColor: withAlpha(color, 0.18) }]}>
          <Icon size={18} color={color} strokeWidth={2.2} />
        </View>
      ) : null}
      <View style={styles.text}>
        <AppText variant="callout" weight="500" tone={titleTone} numberOfLines={2}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="footnote" tone="secondary" numberOfLines={2}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {right}
      {onPress && !right ? <ChevronRight size={18} color={colors.textTertiary} /> : null}
    </>
  );

  if (!onPress) {
    return (
      <View
        style={styles.row}
        accessible
        accessibilityLabel={[title, subtitle].filter(Boolean).join(', ')}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      onPress={() => {
        tapHaptic();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle].filter(Boolean).join(', ')}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.row,
        pressed ? styles.pressed : null,
        disabled ? styles.disabled : null,
      ]}>
      {content}
    </Pressable>
  );
}

/** Thin line between rows of the same card. */
export function RowDivider() {
  return <View style={styles.divider} />;
}

const styles = StyleSheet.create({
  row: {
    minHeight: touchTarget + spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  pressed: {
    backgroundColor: colors.wash,
  },
  disabled: {
    opacity: 0.5,
  },
  icon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    gap: 2,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: spacing.lg + 32 + spacing.md,
    backgroundColor: colors.glass.border,
  },
});
