import { Delete } from 'lucide-react-native';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { colors, spacing, withAlpha } from '@/constants/theme';
import { PIN_LENGTH } from '@/lib/security/pin';

import { AppText } from './AppText';
import { GlassSurface } from './GlassSurface';
import { PressableScale } from './PressableScale';

export type PinPadProps = {
  value: string;
  onChange: (value: string) => void;
  length?: number;
  disabled?: boolean;
  /** Red dots, e.g. after a wrong PIN. */
  error?: boolean;
  /** Increase it to shake the dots once (wrong or mismatched PIN). */
  shakeKey?: number;
};

const KEY_SIZE = 64;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'delete'] as const;

/**
 * PIN dots plus a round glass number pad. We draw our own keypad instead of
 * the system keyboard, so the PIN never goes through keyboard apps or their
 * suggestions.
 */
export function PinPad({
  value,
  onChange,
  length = PIN_LENGTH,
  disabled = false,
  error = false,
  shakeKey = 0,
}: PinPadProps) {
  const reduceMotion = useReducedMotion();
  const offset = useSharedValue(0);

  useEffect(() => {
    if (shakeKey === 0 || reduceMotion) return;
    offset.set(
      withSequence(
        withTiming(-12, { duration: 50 }),
        withTiming(12, { duration: 60 }),
        withTiming(-8, { duration: 60 }),
        withTiming(8, { duration: 60 }),
        withTiming(0, { duration: 50 }),
      ),
    );
  }, [shakeKey, reduceMotion, offset]);

  const dotsStyle = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }));

  const type = (digit: string) => {
    if (value.length < length) onChange(value + digit);
  };

  return (
    <View style={styles.root}>
      <Animated.View
        style={[styles.dots, dotsStyle]}
        accessible
        accessibilityLabel={`${value.length} of ${length} digits entered`}
        accessibilityLiveRegion="polite">
        {Array.from({ length }, (_, index) => (
          <View
            key={index}
            style={[
              styles.dot,
              index < value.length && styles.dotFilled,
              error && styles.dotError,
              error && index < value.length && styles.dotErrorFilled,
            ]}
          />
        ))}
      </Animated.View>

      <View style={styles.grid}>
        {KEYS.map((key) => {
          if (key === '') return <View key="blank" style={styles.blank} />;
          if (key === 'delete') {
            return (
              <PressableScale
                key="delete"
                onPress={() => onChange(value.slice(0, -1))}
                onLongPress={() => onChange('')}
                disabled={disabled || value.length === 0}
                accessibilityLabel="Delete"
                accessibilityHint="Long press to clear"
                style={styles.blank}>
                <View style={styles.deleteKey}>
                  <Delete size={26} color={colors.text} strokeWidth={1.8} />
                </View>
              </PressableScale>
            );
          }
          return (
            <PressableScale
              key={key}
              onPress={() => type(key)}
              disabled={disabled}
              accessibilityLabel={key}>
              <GlassSurface radius={KEY_SIZE / 2} blur={false} highlight style={styles.key}>
                <AppText style={styles.digit}>{key}</AppText>
              </GlassSurface>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const DOT = 14;

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    gap: spacing.xxxl,
  },
  dots: {
    flexDirection: 'row',
    gap: spacing.lg + spacing.xs,
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    borderWidth: 1.5,
    borderColor: withAlpha(colors.text, 0.35),
  },
  dotFilled: {
    backgroundColor: colors.text,
    borderColor: colors.text,
  },
  dotError: {
    borderColor: colors.danger,
  },
  dotErrorFilled: {
    backgroundColor: colors.danger,
  },
  grid: {
    width: KEY_SIZE * 3 + spacing.xxl * 2,
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.xxl,
    rowGap: spacing.lg,
  },
  key: {
    width: KEY_SIZE,
    height: KEY_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blank: {
    width: KEY_SIZE,
    height: KEY_SIZE,
  },
  deleteKey: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  digit: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '300',
    color: colors.text,
  },
});
