import { useState, type ComponentRef, type Ref } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { appearance, colors, spacing } from '@/constants/theme';

import { AppText } from './AppText';

export type CodeInputProps = {
  value: string;
  onChangeText: (value: string) => void;
  /** Spoken name, e.g. "Pairing code". */
  label: string;
  length?: number;
  error?: boolean;
  editable?: boolean;
  onSubmitEditing?: () => void;
  ref?: Ref<ComponentRef<typeof TextInput>>;
};

/**
 * One box per digit. A real (invisible) TextInput sits on top of the boxes,
 * so tapping, pasting and the number keyboard all work as normal and screen
 * readers see a single field.
 */
export function CodeInput({
  value,
  onChangeText,
  label,
  length = 6,
  error = false,
  editable = true,
  onSubmitEditing,
  ref,
}: CodeInputProps) {
  const [focused, setFocused] = useState(false);
  const activeIndex = Math.min(value.length, length - 1);

  return (
    <View style={styles.root}>
      <View
        style={styles.row}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden>
        {Array.from({ length }, (_, index) => {
          const active = focused && index === activeIndex;
          return (
            <View
              key={index}
              style={[styles.box, active && styles.boxActive, error && styles.boxError]}>
              <AppText variant="title" style={styles.digit}>
                {value[index] ?? ''}
              </AppText>
            </View>
          );
        })}
      </View>
      <TextInput
        ref={ref}
        value={value}
        onChangeText={(text) => onChangeText(text.replace(/\D/g, '').slice(0, length))}
        keyboardType="number-pad"
        inputMode="numeric"
        autoComplete="off"
        maxLength={length}
        caretHidden
        editable={editable}
        keyboardAppearance={appearance.keyboard}
        returnKeyType="done"
        onSubmitEditing={onSubmitEditing}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        accessibilityLabel={label}
        accessibilityValue={{ text: value ? [...value].join(' ') : 'Empty' }}
        style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  box: {
    flex: 1,
    height: 56,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.glass.border,
    backgroundColor: colors.glass.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxActive: {
    borderColor: colors.accent,
    backgroundColor: colors.glass.fillStrong,
  },
  boxError: {
    borderColor: colors.danger,
  },
  digit: {
    fontVariant: ['tabular-nums'],
  },
  input: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0,
    color: 'transparent',
  },
});
