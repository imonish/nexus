import { MessageCircle, SquarePen, Sparkles } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ChatBubble, TypingBubble } from '@/components/assistant/ChatBubble';
import { COMPOSER_HEIGHT, Composer } from '@/components/assistant/Composer';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/components/SectionHeader';
import { AppText, GlassCard, GlassPill, RoundGlassButton, useToast } from '@/components/ui';
import { colors, spacing, withAlpha } from '@/constants/theme';
import { clearChat, sendText, sendVoice, useChat } from '@/lib/assistant/chat';
import { stopSpeaking } from '@/lib/assistant/speech';
import type { RecordingResult } from '@/lib/assistant/useVoiceRecorder';
import { errorHaptic } from '@/lib/haptics';
import { useApi } from '@/lib/hooks/useApi';

/** What the real hub can answer today. */
const LIVE_SUGGESTIONS = [
  "I'm home",
  "How's my Legion doing?",
  'Is my phone charging?',
  'What is using the most memory?',
  // The calculator, not Notepad: closing it can never lose any work.
  'Open the calculator',
  'Close the calculator',
] as const;

const DEMO_SUGGESTIONS = [
  "How's my Legion doing?",
  'Close Spotify on Legion',
  'What did I eat today?',
  'How much did I spend this week?',
  'How are my check-ins going?',
] as const;

export default function AssistantScreen() {
  const api = useApi();
  const toast = useToast();
  const messages = useChat((state) => state.messages);
  const thinking = useChat((state) => state.thinking);
  const [lift, setLift] = useState(0);
  const [rootHeight, setRootHeight] = useState(0);

  const transcribing = messages.some((message) => message.voice?.transcribing);
  const live = api.mode === 'real';
  const suggestions = live ? LIVE_SUGGESTIONS : DEMO_SUGGESTIONS;
  const send = (text: string) => void sendText(api, text);

  const onRecording = (result: RecordingResult) => {
    switch (result.kind) {
      case 'audio':
        void sendVoice(api, result.file, result.durationMs);
        return;
      case 'too_short':
        toast.show({ tone: 'info', message: 'Hold the mic while you talk, then let go.' });
        return;
      case 'no_permission':
        errorHaptic();
        toast.show({
          tone: 'error',
          message: 'Nexus needs the microphone for voice questions. Allow it in Settings.',
        });
        return;
      case 'failed':
        errorHaptic();
        toast.show({ tone: 'error', message: "Couldn't record. Try again, or type instead." });
        return;
      case 'cancelled':
        return;
    }
  };

  const onLift = useCallback((px: number) => setLift(px), []);

  return (
    <View style={styles.root} onLayout={(event) => setRootHeight(event.nativeEvent.layout.height)}>
      <Screen
        title="Assistant"
        subtitle="Answers from your own hub"
        autoScrollToEnd={messages.length > 0}
        extraBottomSpace={COMPOSER_HEIGHT + spacing.lg + lift}
        headerRight={
          messages.length > 0 ? (
            <RoundGlassButton
              icon={SquarePen}
              size={44}
              accessibilityLabel="New chat"
              accessibilityHint="Clears this conversation"
              onPress={() => {
                stopSpeaking();
                clearChat();
              }}
            />
          ) : undefined
        }>
        {messages.length === 0 ? (
          <>
            <GlassCard>
              <View style={styles.intro}>
                <View style={styles.introIcon}>
                  <Sparkles size={26} color={colors.accent} strokeWidth={1.8} />
                </View>
                <AppText variant="title" align="center">
                  Ask Nexus anything
                </AppText>
                <AppText variant="footnote" tone="secondary" align="center">
                  Type below, or hold the mic and talk. Nexus looks things up on your{' '}
                  {live ? 'devices' : 'devices, basket and routines'}, shows which tools it used,
                  and asks for your PIN before it closes an app.
                </AppText>
              </View>
            </GlassCard>

            <SectionHeader title="Try asking" />
            <View style={styles.suggestions}>
              {suggestions.map((suggestion) => (
                <GlassPill
                  key={suggestion}
                  label={suggestion}
                  icon={MessageCircle}
                  onPress={() => send(suggestion)}
                  disabled={thinking}
                  accessibilityHint="Sends this question to the assistant"
                />
              ))}
            </View>
          </>
        ) : (
          <View accessibilityLiveRegion="polite">
            {messages.map((message) => (
              <ChatBubble key={message.id} message={message} />
            ))}
            {thinking && !transcribing ? <TypingBubble /> : null}
          </View>
        )}
      </Screen>

      <Composer
        disabled={thinking}
        onSendText={send}
        onRecording={onRecording}
        onLift={onLift}
        rootHeight={rootHeight}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  intro: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  introIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: withAlpha(colors.accent, 0.14),
    marginBottom: spacing.xs,
  },
  suggestions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
