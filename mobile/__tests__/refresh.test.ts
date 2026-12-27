import { QueryClient, QueryObserver } from '@tanstack/react-query';

import { queryKeys } from '@/lib/api/queryKeys';
import { refresh } from '@/lib/hooks/refresh';

/** A screen that shows this query. `later` holds back every answer after the first one. */
function watch(client: QueryClient, queryKey: readonly unknown[], later?: Promise<void>) {
  let asked = 0;
  const observer = new QueryObserver(client, {
    queryKey,
    queryFn: async () => {
      asked += 1;
      if (asked > 1) await later;
      return asked;
    },
  });
  const stop = observer.subscribe(() => undefined);
  return { stop, value: () => client.getQueryData(queryKey), asked: () => asked };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

test('a saved photo does not wait for the report the model is still writing', async () => {
  const client = new QueryClient();
  let finishReport = () => undefined as void;
  const slow = new Promise<void>((resolve) => (finishReport = resolve));
  const list = watch(client, [...queryKeys.allBasket(), 'today']);
  const report = watch(client, [...queryKeys.allReports(), 'today'], slow);
  await settled();

  await refresh(client, [queryKeys.allBasket(), queryKeys.allReports()]);

  expect(list.value()).toBe(2); // the list is fresh when the sheet closes
  expect(report.asked()).toBe(2); // the report was asked for again ...
  expect(report.value()).toBe(1); // ... but nobody waited for it

  finishReport();
  await settled();
  expect(report.value()).toBe(2);
  list.stop();
  report.stop();
  client.clear();
});
