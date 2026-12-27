import { Mic } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { TAB_BAR_HEIGHT } from '@/constants/layout';
import { colors, motion } from '@/constants/theme';
import { useChat } from '@/lib/assistant/chat';
import { askByVoice, closeTalk, startListening, useTalk } from '@/lib/assistant/talk';
import { useRecordingProblem } from '@/lib/assistant/useRecordingProblem';
import { useVoiceRecorder } from '@/lib/assistant/useVoiceRecorder';
import { selectionHaptic, tapHaptic } from '@/lib/haptics';
import { useApi } from '@/lib/hooks/useApi';

/** A press shorter than this is a tap: it opens the Assistant instead of recording. */
const HOLD_MS = 170;
/** Slide this far left while holding to throw the recording away (as in the Assistant). */
const CANCEL_DISTANCE = 90;

const AMBER = '#FFB45E';
const AMBER_HELD = '#FFD39B';
const ON_AMBER = '#1B0F02';

type TalkButtonProps = {
  /** A short tap, or a screen reader's double-tap. */
  onTap: () => void;
  /** Recording starts: bring Home, and its lion, to the front. */
  onHold: () => void;
};

/** The round mic beside the tabs. Hold it and the lion becomes your voice; let go to send. */
export function TalkButton({ onTap, onHold }: TalkButtonProps) {
  const api = useApi();
  const explain = useRecordingProblem();
  const thinking = useChat((state) => state.thinking);
  const listening = useTalk((state) => state.phase === 'listening');
  const cancelArmed = useTalk((state) => state.cancelArmed);

  const voice = useVoiceRecorder((result) => {
    if (result.kind === 'audio') return void askByVoice(api, result.file, result.durationMs);
    closeTalk();
    explain(result);
  });
  const level = voice.levels.at(-1) ?? 0;
  useEffect(() => {
    if (useTalk.getState().phase === 'listening') {
      useTalk.setState({ level, recording: voice.recording });
    }
  }, [level, voice.recording]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startX = useRef(0);
  const held = useRef(false);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (held.current) closeTalk();
    },
    [],
  );

  const letGo = (cancel: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!held.current) {
      if (!cancel) onTap();
      return;
    }
    held.current = false;
    void voice.finish(cancel || useTalk.getState().cancelArmed);
  };

  const responder = {
    onStartShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (event: GestureResponderEvent) => {
      startX.current = event.nativeEvent.pageX;
      tapHaptic();
      if (thinking) return; // one question at a time; a tap still opens the Assistant
      timer.current = setTimeout(() => {
        timer.current = null;
        held.current = true;
        startListening();
        onHold();
        void voice.start();
      }, HOLD_MS);
    },
    onResponderMove: (event: GestureResponderEvent) => {
      if (!held.current) return;
      const armed = event.nativeEvent.pageX - startX.current < -CANCEL_DISTANCE;
      if (armed !== useTalk.getState().cancelArmed) {
        useTalk.setState({ cancelArmed: armed });
        selectionHaptic();
      }
    },
    onResponderRelease: () => letGo(false),
    onResponderTerminate: () => letGo(true),
  };

  const body = useAnimatedStyle(() => ({
    transform: [{ scale: withTiming(listening ? 1.14 : 1, { duration: motion.base }) }],
  }));
  const fill = cancelArmed ? colors.danger : listening ? AMBER_HELD : AMBER;

  return (
    <View
      {...responder}
      accessible
      accessibilityRole="button"
      accessibilityLabel="Ask Nexus"
      accessibilityHint="Opens the assistant. Hold to ask by voice"
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={onTap}>
      <Animated.View style={[styles.mic, { backgroundColor: fill }, body]}>
        <Mic size={25} color={ON_AMBER} strokeWidth={1.8} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  mic: {
    width: TAB_BAR_HEIGHT,
    height: TAB_BAR_HEIGHT,
    borderRadius: TAB_BAR_HEIGHT / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
