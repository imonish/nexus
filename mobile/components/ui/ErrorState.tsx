import { CircleAlert } from 'lucide-react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { toUserMessage } from '@/lib/api/errors';

import { EmptyState } from './EmptyState';

export type ErrorStateProps = {
  error: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  title?: string;
  style?: StyleProp<ViewStyle>;
};

/** Friendly error with a "Try again" button. Never shows raw error text or stack traces. */
export function ErrorState({
  error,
  onRetry,
  retrying,
  title = "Couldn't load this",
  style,
}: ErrorStateProps) {
  return (
    <EmptyState
      icon={CircleAlert}
      tone="danger"
      title={title}
      message={toUserMessage(error)}
      actionLabel={onRetry ? 'Try again' : undefined}
      onAction={onRetry}
      actionLoading={retrying}
      style={style}
    />
  );
}
