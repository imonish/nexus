import { getToken, useSession } from '@/lib/store/session';

import { authHeaders } from './client';

export type HubFile = { uri: string; headers?: Record<string, string> };

/**
 * A photo or sound the hub keeps, e.g. "/basket/0f3a/photo": its full address, and the token
 * in the headers, because the hub protects it. Addresses from elsewhere (a file on this phone)
 * come back as they are, without the token.
 */
export async function hubFile(url: string): Promise<HubFile> {
  if (!url.startsWith('/')) return { uri: url };
  const { deviceId, hubUrl } = useSession.getState();
  const uri = `${(hubUrl ?? '').replace(/\/$/, '')}${url}`;
  const token = await getToken();
  return token && deviceId
    ? { uri, headers: authHeaders({ hubUrl: '', deviceId, token }) }
    : { uri };
}
