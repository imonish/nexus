import { useEffect, useState } from 'react';

import { useConnection } from '@/lib/store/realtime';

/** Reconnecting is normal for a moment, for example when the app comes back to the front. */
const GRACE_MS = 1_500;

/** True while the hub is connected. A short gap doesn't count, so the lion's light doesn't flicker. */
export function useSteadyLive(): boolean {
  const connected = useConnection((state) => state.status === 'connected');
  const [live, setLive] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setLive(connected), connected ? 0 : GRACE_MS);
    return () => clearTimeout(timer);
  }, [connected]);
  return live;
}
