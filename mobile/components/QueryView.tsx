import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { ErrorState } from '@/components/ui';

type QueryViewProps<T> = {
  query: UseQueryResult<T, Error>;
  /** Shown on the first load (skeletons). */
  loading: ReactNode;
  /** Shown when the data arrived but there is nothing in it. */
  empty?: ReactNode;
  isEmpty?: (data: T) => boolean;
  errorTitle?: string;
  /** Replaces the standard error card on a failed first load, e.g. "No location yet". */
  loadingError?: ReactNode;
  children: (data: T) => ReactNode;
};

/**
 * Renders the right state for a query, so every screen gets loading, empty
 * and error (with retry) states the same way. If a background refresh fails
 * while data is already on screen, the data stays visible.
 */
export function QueryView<T>({
  query,
  loading,
  empty,
  isEmpty,
  errorTitle,
  loadingError,
  children,
}: QueryViewProps<T>) {
  if (query.isPending) return <>{loading}</>;
  if (query.isLoadingError) {
    if (loadingError) return <>{loadingError}</>;
    return (
      <ErrorState
        error={query.error}
        title={errorTitle}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  if (empty && isEmpty?.(query.data)) return <>{empty}</>;
  return <>{children(query.data)}</>;
}
