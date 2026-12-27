import { router } from 'expo-router';
import { useEffect } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { ProposalCard } from '@/components/assistant/ProposalCard';
import { AppText, GlassSurface, PressableScale } from '@/components/ui';
import { nightInk } from '@/constants/ink';
import { HOME_PADDING } from '@/constants/layout';
import { useChat } from '@/lib/assistant/chat';
import { stopSpeaking, useSpeaking } from '@/lib/assistant/speech';
import { closeTalk, useTalk } from '@/lib/assistant/talk';

/** An answer stays long enough to read it calmly. */
const readingMs = (text: string) => Math.max(6_000, 2_500 + text.length * 70);

/** What you said and what Nexus answered, on top of the lion. The chat keeps both. */
export function TalkOverlay({ middle, bottom }: { middle: number; bottom: number }) {
  const phase = useTalk((state) => state.phase);
  if (phase === 'listening') return <Listening middle={middle} />;
  if (phase === 'thinking') {
    return (
      <Animated.View entering={FadeIn.delay(250)} style={[styles.answer, { bottom }]}>
        <AppText style={styles.text} accessibilityLiveRegion="polite">
          Thinking…
        </AppText>
      </Animated.View>
    );
  }
  if (phase === 'answer') return <Answer bottom={bottom} />;
  return null;
}

/** Sits in the middle of the ring that the lion has turned into. */
function Listening({ middle }: { middle: number }) {
  const recording = useTalk((state) => state.recording);
  const cancel = useTalk((state) => state.cancelArmed);
  return (
    <Animated.View
      entering={FadeIn.duration(400)}
      exiting={FadeOut.duration(150)}
      accessibilityLiveRegion="polite"
      style={[styles.ring, { top: middle - 60 }]}>
      <AppText align="center" style={styles.heard}>
        {cancel ? 'Let go to cancel' : recording ? 'Listening…' : 'One moment…'}
      </AppText>
      <AppText variant="footnote" align="center" style={styles.hint}>
        {cancel ? 'Nothing will be sent' : 'Let go to send. Slide left to cancel.'}
      </AppText>
    </Animated.View>
  );
}

function Answer({ bottom }: { bottom: number }) {
  const id = useTalk((state) => state.answerId);
  const messages = useChat((state) => state.messages);
  const index = messages.findIndex((message) => message.id === id);
  const message = messages[index];
  const question = messages[index - 1]?.role === 'user' ? messages[index - 1].text : '';
  const speaking = useSpeaking((state) => state.id === id);
  // A question about an action waits for you; everything else leaves by itself.
  const waits = Boolean(message?.proposal);
  const text = message?.text ?? '';

  useEffect(() => {
    if (!message) return closeTalk(); // the chat was cleared
    if (waits || speaking) return;
    const timer = setTimeout(closeTalk, readingMs(text));
    return () => clearTimeout(timer);
  }, [message, waits, speaking, text]);

  if (!message) return null;
  const close = () => {
    stopSpeaking();
    closeTalk();
  };
  return (
    <Animated.View
      entering={FadeIn.duration(500)}
      exiting={FadeOut.duration(200)}
      style={[styles.answer, { bottom }]}>
      {question ? (
        <AppText variant="subhead" weight="400" numberOfLines={2} style={styles.question}>
          {question}
        </AppText>
      ) : null}
      <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
        <AppText accessibilityLiveRegion="polite" style={styles.text}>
          {text}
        </AppText>
      </ScrollView>
      {message.proposal ? (
        <GlassSurface radius={22} strong blur={false} style={styles.proposal}>
          <ProposalCard messageId={message.id} proposal={message.proposal} />
        </GlassSurface>
      ) : null}
      <View style={styles.buttons}>
        <TextButton label="Close" onPress={close} />
        <TextButton
          label="Open chat"
          onPress={() => {
            closeTalk();
            router.navigate('/assistant');
          }}
        />
      </View>
    </Animated.View>
  );
}

function TextButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressableScale onPress={onPress} accessibilityLabel={label} style={styles.button}>
      <AppText variant="subhead" style={{ color: nightInk.text }}>
        {label}
      </AppText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  ring: {
    position: 'absolute',
    alignSelf: 'center',
    width: 180,
    minHeight: 120,
    justifyContent: 'center',
    gap: 10,
    pointerEvents: 'none',
  },
  heard: {
    fontSize: 21,
    lineHeight: 26,
    color: nightInk.text,
  },
  hint: {
    color: nightInk.dim,
  },
  answer: {
    position: 'absolute',
    left: HOME_PADDING,
    right: HOME_PADDING,
    gap: 10,
  },
  question: {
    color: nightInk.dim,
  },
  scroll: {
    maxHeight: 200,
    flexGrow: 0,
  },
  text: {
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.35,
    color: nightInk.text,
  },
  proposal: {
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  buttons: {
    flexDirection: 'row',
    gap: 8,
  },
  button: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
});
