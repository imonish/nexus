import { appConfig } from '@/lib/config';

const HUB_URL =
  /^(https?):\/\/([a-z\d-]+(?:\.[a-z\d-]+)*|\[[\da-f:.]+\])(:\d{1,5})?(\/[^\s?#]*)?$/i;

/**
 * Turns what people type into a clean base URL, or null if it can't be a hub
 * address. "Legion.tailnet-name.ts.net:8000/" → "http://legion.tailnet-name.ts.net:8000".
 * Plain http is fine inside a tailnet: Tailscale already encrypts the traffic.
 */
export function parseHubUrl(input: string): string | null {
  let value = input.trim();
  if (!value) return null;
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(value)) value = `http://${value}`;
  const match = HUB_URL.exec(value);
  if (!match) return null;
  const [, scheme, host, port = '', path = ''] = match;
  if (port && Number(port.slice(1)) > 65_535) return null;
  return `${scheme.toLowerCase()}://${host.toLowerCase()}${port}${path.replace(/\/+$/, '')}`;
}

/** http://host:8000 → ws://host:8000/api/v1/ws?token=… (https becomes wss). */
export function hubSocketUrl(hubUrl: string, token: string): string {
  const base = hubUrl.replace(/^http(s?):\/\//i, (_match, secure: string) => `ws${secure}://`);
  return `${base}${appConfig.apiPrefix}/ws?token=${encodeURIComponent(token)}`;
}
