import { useCallback, useState } from 'react';

/**
 * Pull-to-refresh state. Kept separate from TanStack Query's `isRefetching`
 * so background refreshes don't show the spinner, only the user's own pull.
 */
export function useRefresh(refetch: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);
  return { refreshing, onRefresh };
}
