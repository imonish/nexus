import { Search, X } from 'lucide-react-native';
import { useState, type ComponentRef, type Ref } from 'react';
import { Pressable, StyleSheet, TextInput, type TextInputProps } from 'react-native';

import { fontStyle } from '@/constants/fonts';
import { appearance, colors, radii, spacing, touchTarget, typography } from '@/constants/theme';

import { GlassSurface } from './GlassSurface';

export type SearchFieldProps = Omit<TextInputProps, 'style' | 'value' | 'onChangeText'> & {
  value: string;
  onChangeText: (text: string) => void;
  /** Spoken name, e.g. "Search running apps". */
  accessibilityLabel: string;
  ref?: Ref<ComponentRef<typeof TextInput>>;
};

/** Pill-shaped search box with a magnifier and a clear button once something is typed. */
export function SearchField({
  value,
  onChangeText,
  accessibilityLabel,
  ref,
  onFocus,
  onBlur,
  ...input
}: SearchFieldProps) {
  const [focused, setFocused] = useState(false);

  return (
    <GlassSurface
      radius={radii.pill}
      blur={false}
      fillColor={colors.glass.fill}
      style={[styles.field, { borderColor: focused ? colors.accent : colors.glass.border }]}>
      <Search size={18} color={colors.textSecondary} strokeWidth={2} />
      <TextInput
        ref={ref}
        value={value}
        onChangeText={onChangeText}
        style={styles.input}
        placeholderTextColor={colors.textTertiary}
        selectionColor={colors.accent}
        cursorColor={colors.accent}
        keyboardAppearance={appearance.keyboard}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        maxFontSizeMultiplier={1.6}
        accessibilityLabel={accessibilityLabel}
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
      {value.length > 0 ? (
        <Pressable
          onPress={() => onChangeText('')}
          hitSlop={(touchTarget - 20) / 2}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          style={styles.clear}>
          <X size={12} color={colors.white} strokeWidth={3} />
        </Pressable>
      ) : null}
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  field: {
    height: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  input: {
    ...typography.callout,
    ...fontStyle(),
    flex: 1,
    color: colors.text,
    // The glass border already shows focus; no extra browser outline on the web.
    outlineWidth: 0,
    paddingVertical: 0,
    paddingHorizontal: 0,
    height: '100%',
  },
  clear: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.textSecondary,
  },
});
