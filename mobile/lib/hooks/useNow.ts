import { useEffect, useState } from 'react';

/**
 * The current time, refreshed every `intervalMs`. Keeps labels such as
 * "Good morning" or "5 min ago" correct while a screen stays open.
 */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
