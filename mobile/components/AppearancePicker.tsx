import { Check } from 'lucide-react-native';
import { Fragment } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { RowDivider } from '@/components/ListRow';
import { AppText, GlassCard, useToast } from '@/components/ui';
import { activeTheme, colors, spacing, touchTarget } from '@/constants/theme';
import { THEME_ORDER, themes, type Theme } from '@/constants/themes';
import { tapHaptic } from '@/lib/haptics';
import { applyTheme } from '@/lib/themePreference';

/**
 * Lists the colour themes. Picking one saves it and restarts the app's
 * JavaScript, so every screen is drawn again in the new colours.
 */
export function AppearancePicker() {
  const toast = useToast();

  const pick = (theme: Theme) => {
    if (theme.id === activeTheme.id) return;
    tapHaptic();
    if (!applyTheme(theme.id)) {
      toast.show({
        tone: 'success',
        message: `${theme.name} saved. Close and reopen Nexus to see it.`,
      });
    }
  };

  return (
    <GlassCard padding={0}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Theme">
        {THEME_ORDER.map((id, index) => (
          <Fragment key={id}>
            {index > 0 ? <RowDivider /> : null}
            <ThemeRow
              theme={themes[id]}
              selected={id === activeTheme.id}
              onPress={() => pick(themes[id])}
            />
          </Fragment>
        ))}
      </View>
    </GlassCard>
  );
}

type ThemeRowProps = {
  theme: Theme;
  selected: boolean;
  onPress: () => void;
};

function ThemeRow({ theme, selected, onPress }: ThemeRowProps) {
  const [base, mid, accent] = theme.swatch;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${theme.name}. ${theme.description}`}
      accessibilityHint={selected ? undefined : 'Restarts Nexus in this look'}
      style={({ pressed }) => [styles.row, pressed && !selected ? styles.pressed : null]}>
      {/* A tiny preview: the background, a glow and the accent colour. */}
      <View style={[styles.swatch, { backgroundColor: base }]}>
        <View style={[styles.swatchGlow, { backgroundColor: mid }]} />
        <View style={[styles.swatchDot, { backgroundColor: accent }]} />
      </View>
      <View style={styles.text}>
        <AppText variant="callout" weight="500">
          {theme.name}
        </AppText>
        <AppText variant="footnote" tone="secondary" numberOfLines={2}>
          {theme.description}
        </AppText>
      </View>
      {selected ? (
        <View style={styles.check}>
          <Check size={14} color={colors.onAccent} strokeWidth={3} />
        </View>
      ) : null}
    </Pressable>
  );
}

const SWATCH = 36;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: touchTarget + spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  pressed: {
    backgroundColor: colors.wash,
  },
  swatch: {
    width: SWATCH,
    height: SWATCH,
    borderRadius: SWATCH / 2,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  swatchGlow: {
    position: 'absolute',
    width: SWATCH,
    height: SWATCH,
    borderRadius: SWATCH / 2,
    left: -SWATCH * 0.35,
    top: -SWATCH * 0.35,
    opacity: 0.9,
  },
  swatchDot: {
    position: 'absolute',
    width: SWATCH * 0.36,
    height: SWATCH * 0.36,
    borderRadius: SWATCH,
    right: SWATCH * 0.16,
    bottom: SWATCH * 0.16,
  },
  text: {
    flex: 1,
    gap: spacing.xxs,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
});
