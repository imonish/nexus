import { useState, type ComponentRef, type Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { fontStyle } from '@/constants/fonts';
import { appearance, colors, radii, spacing, typography } from '@/constants/theme';

import { AppText } from './AppText';
import { GlassSurface } from './GlassSurface';

export type GlassTextFieldProps = Omit<TextInputProps, 'style'> & {
  label: string;
  /** Grey hint under the field (hidden while an error shows). */
  helper?: string;
  error?: string | null;
  ref?: Ref<ComponentRef<typeof TextInput>>;
};

/** Labelled text field on glass. The border turns blue while focused and red on error. */
export function GlassTextField({
  label,
  helper,
  error,
  ref,
  onFocus,
  onBlur,
  ...input
}: GlassTextFieldProps) {
  const [focused, setFocused] = useState(false);
  const borderColor = error ? colors.danger : focused ? colors.accent : colors.glass.border;

  return (
    <View style={styles.root}>
      <AppText
        variant="footnote"
        tone="secondary"
        weight="600"
        importantForAccessibility="no"
        accessibilityElementsHidden>
        {label}
      </AppText>
      <GlassSurface
        radius={radii.control}
        blur={false}
        fillColor={colors.glass.fill}
        style={[styles.field, { borderColor }]}>
        <TextInput
          ref={ref}
          style={styles.input}
          placeholderTextColor={colors.textTertiary}
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          keyboardAppearance={appearance.keyboard}
          maxFontSizeMultiplier={1.6}
          accessibilityLabel={label}
          accessibilityHint={error ?? helper}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          {...input}
        />
      </GlassSurface>
      {error ? (
        <AppText variant="footnote" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : helper ? (
        <AppText variant="footnote" tone="tertiary">
          {helper}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.sm,
  },
  field: {
    minHeight: 52,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  input: {
    ...typography.body,
    ...fontStyle(),
    color: colors.text,
    // The glass border already shows focus; no extra browser outline on the web.
    outlineWidth: 0,
    paddingVertical: spacing.md,
    paddingHorizontal: 0,
  },
});
