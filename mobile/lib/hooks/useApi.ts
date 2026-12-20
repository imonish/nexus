import { useMemo } from 'react';

import { getApiClient, type ApiClient } from '@/lib/api/client';
import { getToken, selectApiMode, useSession } from '@/lib/store/session';

/** The API client for the current mode (mock or real hub). */
export function useApi(): ApiClient {
  const mode = useSession(selectApiMode);
  const hubUrl = useSession((state) => state.hubUrl);
  const deviceId = useSession((state) => state.deviceId);
  return useMemo(
    () => getApiClient({ mode, hubUrl, deviceId, getToken }),
    [mode, hubUrl, deviceId],
  );
}
