import { ArrowUp, ChevronLeft, Mic } from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Keyboard,
  type GestureResponderEvent,
  Platform,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, GlassSurface, PressableScale } from '@/components/ui';
import {
  CONTENT_MAX_WIDTH,
  SCREEN_PADDING,
  TAB_BAR_HEIGHT,
  tabBarBottomOffset,
} from '@/constants/layout';
import { fontStyle } from '@/constants/fonts';
import { appearance, colors, motion, spacing, typography, withAlpha } from '@/constants/theme';
import {
  WAVE_BARS,
  MAX_RECORDING_MS,
  type RecordingResult,
  useVoiceRecorder,
} from '@/lib/assistant/useVoiceRecorder';
import { formatDuration } from '@/lib/format';
import { selectionHaptic, tapHaptic } from '@/lib/haptics';

/** Height of the composer bar, so the chat can leave room for it. */
export const COMPOSER_HEIGHT = 56;
const BUTTON = 48;
/** Slide this far left while holding the mic to cancel. */
const CANCEL_DISTANCE = 90;

type ComposerProps = {
  disabled: boolean;
  onSendText: (text: string) => void;
  onRecording: (result: RecordingResult) => void;
  /** Tells the screen how far the composer moved up for the keyboard. */
  onLift: (px: number) => void;
  /** Current height of the screen's root view (it shrinks if the OS resizes for the keyboard). */
  rootHeight: number;
};

/**
 * The bar above the tab bar: type and press send, or hold the mic to talk.
 * While holding, slide left to cancel; let go to send. A screen reader can't
 * hold and slide, so with one on, a double-tap starts and another one sends.
 */
export function Composer({ disabled, onSendText, onRecording, onLift, rootHeight }: ComposerProps) {
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [cancelArmed, setCancelArmed] = useState(false);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const keyboard = useKeyboardLift(rootHeight);
  const voice = useVoiceRecorder(onRecording);

  const restingBottom = tabBarBottomOffset(insets.bottom) + TAB_BAR_HEIGHT + spacing.sm;
  const bottom = keyboard.visible ? keyboard.lift + spacing.sm : restingBottom;

  useEffect(() => {
    onLift(keyboard.visible ? Math.max(0, bottom - restingBottom) : 0);
  }, [keyboard.visible, bottom, restingBottom, onLift]);

  const send = () => {
    const trimmed = text.trim();
    if (!trimmed || disabled) return;
    tapHaptic();
    onSendText(trimmed);
    setText('');
  };

  // Hold-to-talk with the plain touch responder: works on Android, iOS and the web,
  // and needs no gesture library root view.
  const startX = useRef(0);
  const armedRef = useRef(false);
  const holdHandlers = {
    onStartShouldSetResponder: () => !disabled,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (event: GestureResponderEvent) => {
      startX.current = event.nativeEvent.pageX;
      armedRef.current = false;
      setCancelArmed(false);
      selectionHaptic();
      Keyboard.dismiss();
      void voice.start();
    },
    onResponderMove: (event: GestureResponderEvent) => {
      const armed = event.nativeEvent.pageX - startX.current < -CANCEL_DISTANCE;
      if (armed !== armedRef.current) {
        armedRef.current = armed;
        setCancelArmed(armed);
        selectionHaptic();
      }
    },
    onResponderRelease: () => void voice.finish(armedRef.current),
    onResponderTerminate: () => void voice.finish(true),
  };

  const hasText = text.trim().length > 0;

  return (
    <View pointerEvents="box-none" style={[styles.layer, { bottom }]}>
      <View style={styles.row}>
        <GlassSurface
          radius={COMPOSER_HEIGHT / 2}
          fillColor={voice.recording ? colors.glass.fillStrong : colors.glass.fill}
          style={styles.field}>
          {voice.recording ? (
            <RecordingBar
              durationMs={voice.durationMs}
              levels={voice.levels}
              cancelArmed={cancelArmed}
            />
          ) : (
            <TextInput
              ref={inputRef}
              value={text}
              onChangeText={setText}
              placeholder="Ask Nexus…"
              placeholderTextColor={colors.textTertiary}
              selectionColor={colors.accent}
              cursorColor={colors.accent}
              keyboardAppearance={appearance.keyboard}
              multiline
              maxLength={2_000}
              submitBehavior="submit"
              returnKeyType="send"
              onSubmitEditing={send}
              // The web ignores submitBehavior: Enter sends there, Shift+Enter adds a line.
              numberOfLines={Platform.OS === 'web' ? 1 : undefined}
              onKeyPress={(event) => {
                const key = event.nativeEvent as { key: string; shiftKey?: boolean };
                if (Platform.OS === 'web' && key.key === 'Enter' && !key.shiftKey) {
                  event.preventDefault();
                  send();
                }
              }}
              maxFontSizeMultiplier={1.4}
              accessibilityLabel="Message to Nexus"
              style={styles.input}
            />
          )}
        </GlassSurface>

        {hasText && !voice.recording ? (
          <PressableScale
            onPress={send}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel="Send"
            style={[styles.button, styles.accentButton, disabled && styles.dim]}>
            <ArrowUp size={22} color={colors.onAccent} strokeWidth={2.6} />
          </PressableScale>
        ) : (
          <View
            {...holdHandlers}
            accessible
            accessibilityRole="button"
            accessibilityLabel={voice.recording ? 'Stop and send' : 'Hold to talk'}
            accessibilityHint="Hold to record a question, slide left to cancel"
            accessibilityState={{ disabled }}
            accessibilityActions={[{ name: 'activate' }]}
            onAccessibilityAction={() => {
              if (voice.recording) void voice.finish();
              else if (!disabled) void voice.start();
            }}>
            <MicButton recording={voice.recording} cancelArmed={cancelArmed} disabled={disabled} />
          </View>
        )}
      </View>
    </View>
  );
}

function MicButton({
  recording,
  cancelArmed,
  disabled,
}: {
  recording: boolean;
  cancelArmed: boolean;
  disabled: boolean;
}) {
  const pulse = useSharedValue(0);
  useEffect(() => {
    pulse.value = recording
      ? withRepeat(
          withSequence(withTiming(1, { duration: 700 }), withTiming(0, { duration: 700 })),
          -1,
        )
      : withTiming(0, { duration: motion.fast });
  }, [recording, pulse]);

  const ring = useAnimatedStyle(() => ({
    opacity: recording ? 0.35 - pulse.value * 0.25 : 0,
    transform: [{ scale: 1 + pulse.value * 0.45 }],
  }));
  const body = useAnimatedStyle(() => ({
    transform: [{ scale: withTiming(recording ? 1.12 : 1, { duration: motion.fast }) }],
  }));

  const fill = cancelArmed ? colors.danger : colors.accent;
  return (
    <View style={styles.micWrap}>
      <Animated.View style={[styles.ring, { backgroundColor: fill }, ring]} />
      <Animated.View
        style={[styles.button, { backgroundColor: fill }, disabled && styles.dim, body]}>
        <Mic size={22} color={colors.onAccent} strokeWidth={2.4} />
      </Animated.View>
    </View>
  );
}

/** Replaces the text field while recording: red dot, timer, live waveform, cancel hint. */
function RecordingBar({
  durationMs,
  levels,
  cancelArmed,
}: {
  durationMs: number;
  levels: number[];
  cancelArmed: boolean;
}) {
  const nearLimit = durationMs > MAX_RECORDING_MS - 10_000;
  const bars = Array.from({ length: WAVE_BARS }, (_, index) => {
    const value = levels[index - (WAVE_BARS - levels.length)];
    return value ?? 0.06;
  });

  return (
    <View style={styles.recording} accessibilityLiveRegion="polite">
      <View style={[styles.dot, { backgroundColor: colors.danger }]} />
      <AppText
        variant="subhead"
        weight="600"
        tone={nearLimit ? 'warning' : 'primary'}
        style={styles.timer}
        accessibilityLabel={`Recording, ${formatDuration(durationMs)}`}>
        {formatDuration(durationMs)}
      </AppText>
      {cancelArmed ? (
        <AppText variant="footnote" tone="danger" weight="600" style={styles.flex}>
          Release to cancel
        </AppText>
      ) : (
        <>
          <View style={styles.wave} importantForAccessibility="no-hide-descendants">
            {bars.map((value, index) => (
              <View
                key={index}
                style={[
                  styles.bar,
                  {
                    height: 4 + value * 22,
                    backgroundColor: withAlpha(colors.accent, 0.35 + value * 0.65),
                  },
                ]}
              />
            ))}
          </View>
          <View style={styles.hint}>
            <ChevronLeft size={14} color={colors.textTertiary} strokeWidth={2.4} />
            <AppText variant="caption" tone="tertiary">
              Cancel
            </AppText>
          </View>
        </>
      )}
    </View>
  );
}

/**
 * Whether the keyboard is up, and how far the composer must rise above the
 * screen's bottom edge to clear it. Some Android setups shrink the window for
 * the keyboard (then the root view is already shorter and little or no lift is
 * needed); edge-to-edge apps don't, so the composer is lifted by hand.
 */
function useKeyboardLift(rootHeight: number): { visible: boolean; lift: number } {
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  // Tallest the screen has been with the keyboard down (derived state, updated during render).
  const [fullHeight, setFullHeight] = useState(rootHeight);
  if (keyboardHeight === 0 && rootHeight > fullHeight) setFullHeight(rootHeight);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, (event) =>
      setKeyboardHeight(event.endCoordinates.height),
    );
    const hide = Keyboard.addListener(hideEvent, () => setKeyboardHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  if (keyboardHeight === 0) return { visible: false, lift: 0 };
  const shrunkBy = Math.max(0, fullHeight - rootHeight);
  return { visible: true, lift: Math.max(0, keyboardHeight - shrunkBy) };
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: SCREEN_PADDING,
  },
  row: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
  },
  field: {
    flex: 1,
    minHeight: COMPOSER_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  input: {
    ...typography.callout,
    ...fontStyle(),
    color: colors.text,
    maxHeight: 112,
    // The glass field already shows focus; drop the browser's outline on the web.
    outlineWidth: 0,
    paddingTop: spacing.md + 2,
    paddingBottom: spacing.md + 2,
  },
  button: {
    width: BUTTON,
    height: BUTTON,
    borderRadius: BUTTON / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accentButton: {
    backgroundColor: colors.accent,
    marginBottom: (COMPOSER_HEIGHT - BUTTON) / 2,
  },
  micWrap: {
    width: BUTTON,
    height: BUTTON,
    marginBottom: (COMPOSER_HEIGHT - BUTTON) / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    width: BUTTON,
    height: BUTTON,
    borderRadius: BUTTON / 2,
  },
  dim: {
    opacity: 0.5,
  },
  recording: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: COMPOSER_HEIGHT,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  timer: {
    fontVariant: ['tabular-nums'],
    minWidth: 36,
  },
  wave: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 28,
    overflow: 'hidden',
  },
  bar: {
    width: 3,
    borderRadius: 1.5,
  },
  hint: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flex: {
    flex: 1,
  },
});
