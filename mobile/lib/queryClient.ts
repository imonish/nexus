import { focusManager, QueryClient } from '@tanstack/react-query';
import { AppState, Platform } from 'react-native';

import { isClientError } from '@/lib/api/errors';

/** One cache for all server data (devices, basket, routines…). */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Retry network hiccups once; a 4xx answer will not fix itself.
      retry: (failureCount, error) => !isClientError(error) && failureCount < 1,
    },
    mutations: {
      retry: false,
    },
  },
});

// React Native has no browser "window focus": refetch stale data when the app returns
// to the foreground instead.
if (Platform.OS !== 'web') {
  focusManager.setEventListener((setFocused) => {
    const subscription = AppState.addEventListener('change', (state) => {
      setFocused(state === 'active');
    });
    return () => subscription.remove();
  });
}
