import { CircleCheck, CircleSlash, CircleX, ShieldCheck } from 'lucide-react-native';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useActionFlow, type ActionOutcome } from '@/components/actions/ActionFlowProvider';
import { AppText, GlassButton, useToast } from '@/components/ui';
import { colors, spacing } from '@/constants/theme';
import { toUserMessage } from '@/lib/api/errors';
import { updateProposal, type ChatMessage, type ProposalState } from '@/lib/assistant/chat';
import { useApi } from '@/lib/hooks/useApi';

type Proposal = NonNullable<ChatMessage['proposal']>;

/** Actions that can lose work get a red button, like everywhere else in the app. */
const RISKY = /\b(close|quit|shut\s?down|delete|remove)\b/i;

const OUTCOME_STATE: Record<ActionOutcome, ProposalState> = {
  done: 'done',
  failed: 'failed',
  cancelled: 'cancelled',
  unknown: 'failed',
};

/**
 * An action the assistant wants to run, with Confirm / Cancel right in the chat.
 * Confirm still asks for the PIN: the assistant can suggest, only you can approve.
 */
export function ProposalCard({ messageId, proposal }: { messageId: string; proposal: Proposal }) {
  const api = useApi();
  const toast = useToast();
  const { confirmProposed } = useActionFlow();
  const { action, state } = proposal;
  const risky = RISKY.test(action.message);

  const confirm = () => {
    updateProposal(messageId, { state: 'confirming' });
    confirmProposed(action, {
      destructive: risky,
      onStarted: () => updateProposal(messageId, { state: 'running' }),
      onSettled: (outcome) =>
        updateProposal(messageId, {
          state: OUTCOME_STATE[outcome],
          note:
            outcome === 'unknown'
              ? "Couldn't tell if it finished. Check the activity log in More."
              : undefined,
        }),
    });
  };

  const cancel = () => {
    updateProposal(messageId, { state: 'cancelled' });
    api.cancelAction(action.action_id).catch((error: unknown) => {
      toast.show({ tone: 'error', message: toUserMessage(error) });
    });
  };

  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <AppText variant="subhead" weight="600">
        {action.message}
      </AppText>
      {state === 'waiting' ? (
        <>
          <View style={styles.note}>
            <ShieldCheck size={14} color={colors.textSecondary} strokeWidth={2} />
            <AppText variant="caption" tone="secondary">
              Needs your PIN
            </AppText>
          </View>
          <View style={styles.buttons}>
            <GlassButton label="Cancel" size="sm" onPress={cancel} style={styles.button} />
            <GlassButton
              label="Confirm"
              size="sm"
              variant={risky ? 'danger' : 'primary'}
              onPress={confirm}
              style={styles.button}
            />
          </View>
        </>
      ) : (
        <ProposalStatus state={state} note={proposal.note} />
      )}
    </View>
  );
}

function ProposalStatus({ state, note }: { state: ProposalState; note?: string }) {
  if (state === 'confirming' || state === 'running') {
    return (
      <View style={styles.note}>
        <ActivityIndicator size="small" color={colors.textSecondary} />
        <AppText variant="footnote" tone="secondary">
          {state === 'confirming' ? 'Waiting for your PIN…' : 'Working on it…'}
        </AppText>
      </View>
    );
  }
  const view = {
    done: { Icon: CircleCheck, color: colors.success, text: 'Done' },
    failed: { Icon: CircleX, color: colors.danger, text: "That didn't work" },
    cancelled: {
      Icon: CircleSlash,
      color: colors.textSecondary,
      text: 'Cancelled. Nothing changed.',
    },
    waiting: { Icon: CircleSlash, color: colors.textSecondary, text: '' },
  }[state];
  return (
    <View style={styles.note}>
      <view.Icon size={16} color={view.color} strokeWidth={2.2} />
      <AppText variant="footnote" tone="secondary" style={styles.noteText}>
        {note ?? view.text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: spacing.sm,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
    gap: spacing.sm,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  noteText: {
    flexShrink: 1,
  },
  buttons: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  button: {
    flex: 1,
  },
});
