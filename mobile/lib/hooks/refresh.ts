import type { QueryClient, QueryKey } from '@tanstack/react-query';

import { queryKeys } from '@/lib/api/queryKeys';

/** The model writes a sentence for each report, and a note search compares meanings: seconds, not milliseconds. */
const SLOW: QueryKey[] = [queryKeys.allReports(), ['notes']];

/**
 * Refreshes what a change touched. It resolves when the quick lists are fresh, so a sheet can
 * close. The slow ones refresh on their own: nobody should look at a spinner for a summary.
 */
export async function refresh(client: QueryClient, keys: QueryKey[]): Promise<void> {
  const isSlow = (key: QueryKey) => SLOW.some((slow) => slow[0] === key[0]);
  const waiting = keys.map((queryKey) => {
    const done = client.invalidateQueries({ queryKey });
    return isSlow(queryKey) ? undefined : done;
  });
  await Promise.all(waiting);
}
