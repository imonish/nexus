import { Mic, Square, Volume2, Wrench } from 'lucide-react-native';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { AppText, GlassPill, GlassSurface } from '@/components/ui';
import { colors, motion, spacing, touchTarget, withAlpha } from '@/constants/theme';
import type { ChatMessage } from '@/lib/assistant/chat';
import { speakMessage, stopSpeaking, useSpeaking } from '@/lib/assistant/speech';
import { formatDuration } from '@/lib/format';
import type { ToolCall } from '@/lib/api/types';

import { ProposalCard } from './ProposalCard';

const RADIUS = 22;

/** "get_devices" → "Get devices". */
function toolName(tool: string): string {
  const words = tool.replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One chat message. You: accent glass on the right. Nexus: clear glass on the left. */
export function ChatBubble({ message }: { message: ChatMessage }) {
  return message.role === 'user' ? (
    <UserBubble message={message} />
  ) : (
    <AssistantBubble message={message} />
  );
}

function UserBubble({ message }: { message: ChatMessage }) {
  const voice = message.voice;
  return (
    <Animated.View entering={FadeInDown.duration(motion.base)} style={[styles.wrap, styles.right]}>
      <GlassSurface
        radius={RADIUS}
        blur={false}
        fillColor={withAlpha(colors.accent, 0.92)}
        style={styles.bubble}>
        {voice ? (
          <View
            style={styles.voiceRow}
            accessible
            accessibilityLabel={`Voice message, ${formatDuration(voice.durationMs)}`}>
            <Mic size={14} color={colors.onAccent} strokeWidth={2.4} />
            <AppText variant="footnote" style={styles.onAccentMuted}>
              {formatDuration(voice.durationMs)}
            </AppText>
          </View>
        ) : null}
        {voice?.transcribing ? (
          <View style={styles.voiceRow}>
            <ActivityIndicator size="small" color={colors.onAccent} />
            <AppText variant="callout" style={styles.onAccent}>
              Transcribing…
            </AppText>
          </View>
        ) : (
          <AppText variant="callout" selectable style={styles.onAccent}>
            {message.text}
          </AppText>
        )}
      </GlassSurface>
    </Animated.View>
  );
}

function AssistantBubble({ message }: { message: ChatMessage }) {
  const speaking = useSpeaking((state) => state.id === message.id);
  const toolCalls = message.toolCalls ?? [];

  return (
    <Animated.View entering={FadeInDown.duration(motion.base)} style={[styles.wrap, styles.left]}>
      {toolCalls.length > 0 ? <ToolChips calls={toolCalls} /> : null}
      <GlassSurface
        radius={RADIUS}
        blur={false}
        fillColor={message.isError ? withAlpha(colors.danger, 0.16) : colors.glass.fillStrong}
        style={styles.bubble}>
        <AppText variant="callout" selectable>
          {message.text}
        </AppText>
        {message.proposal ? (
          <ProposalCard messageId={message.id} proposal={message.proposal} />
        ) : null}
      </GlassSurface>
      {!message.isError ? (
        <Pressable
          onPress={() => (speaking ? stopSpeaking() : void speakMessage(message))}
          hitSlop={(touchTarget - 28) / 2}
          accessibilityRole="button"
          accessibilityLabel={speaking ? 'Stop reading aloud' : 'Read this reply aloud'}
          style={styles.listen}>
          {speaking ? (
            <Square size={12} color={colors.accent} fill={colors.accent} />
          ) : (
            <Volume2 size={14} color={colors.textSecondary} strokeWidth={2.2} />
          )}
          <AppText variant="caption" tone={speaking ? 'accent' : 'secondary'}>
            {speaking ? 'Stop' : 'Listen'}
          </AppText>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

/** The tools the hub used for this answer, e.g. "Get devices · 3 devices, 2 online". */
function ToolChips({ calls }: { calls: ToolCall[] }) {
  return (
    <View style={styles.tools}>
      {calls.map((call, index) => (
        <GlassPill
          key={`${call.tool}-${index}`}
          icon={Wrench}
          size="sm"
          tone="accent"
          label={`${toolName(call.tool)} · ${call.result_summary}`}
          accessibilityLabel={`Used ${toolName(call.tool)}: ${call.result_summary}`}
        />
      ))}
    </View>
  );
}

/** Shown while the hub is thinking. */
export function TypingBubble() {
  return (
    <View style={[styles.wrap, styles.left]} accessible accessibilityLabel="Nexus is thinking">
      <GlassSurface
        radius={RADIUS}
        blur={false}
        fillColor={colors.glass.fillStrong}
        style={styles.typing}>
        <ActivityIndicator size="small" color={colors.textSecondary} />
        <AppText variant="footnote" tone="secondary">
          Thinking…
        </AppText>
      </GlassSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    maxWidth: '88%',
    gap: spacing.xs + 2,
    marginBottom: spacing.lg,
  },
  left: {
    alignSelf: 'flex-start',
  },
  right: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
  },
  bubble: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    gap: spacing.xs,
  },
  onAccent: {
    color: colors.onAccent,
  },
  onAccentMuted: {
    color: withAlpha(colors.onAccent, 0.75),
  },
  voiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  tools: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  listen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    alignSelf: 'flex-start',
  },
  typing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
});
