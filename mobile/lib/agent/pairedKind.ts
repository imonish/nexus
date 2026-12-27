import { backoffDelay } from '@/lib/api/ws';
import { HubError } from '@/lib/hub/client';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The hub gave a clear no (wrong token, unpaired): asking again would not change it. */
const isRefusal = (error: unknown) =>
  error instanceof HubError && error.status >= 400 && error.status < 500 && error.status !== 429;

/**
 * Asks the hub what this app was paired as. While the hub is away (restarting, laptop asleep) it
 * asks again after 1 s, 2 s, 4 s ... up to 30 s. Null: the hub said no, or `stopped` became true.
 */
export async function pairedKind<Kind extends string>(
  ask: () => Promise<{ kind: Kind }>,
  stopped: () => boolean,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<Kind | null> {
  for (let attempt = 0; !stopped(); attempt += 1) {
    try {
      return (await ask()).kind;
    } catch (error) {
      if (isRefusal(error)) return null;
      await wait(backoffDelay(attempt));
    }
  }
  return null;
}
