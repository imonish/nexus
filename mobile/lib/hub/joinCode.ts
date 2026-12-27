import { parseHubUrl } from '@/lib/api/hubUrl';

/** What the QR code on the laptop holds: where the hub is, and a code that works once. */
export type JoinOffer = { hubUrl: string; code: string };

const LENGTH = 8;

/** "k7mp 2xqa" → "K7MP-2XQA". Leaves half-typed codes readable, and drops what can't be in a code. */
export function formatCode(typed: string): string {
  const clean = typed
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, LENGTH);
  return clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

export function isFullCode(code: string): boolean {
  return /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/.test(code);
}

/** The offer in a link such as nexus://pairing?hub=…&code=…, or null if it is not a good one. */
export function readOffer(params: Record<string, string | string[] | undefined>): JoinOffer | null {
  const { hub, code } = params;
  if (typeof hub !== 'string' || typeof code !== 'string') return null;
  const hubUrl = parseHubUrl(hub);
  const clean = formatCode(code);
  return hubUrl && isFullCode(clean) ? { hubUrl, code: clean } : null;
}

/**
 * What the app's own scanner read. The laptop's QR code is http://100.64.1.2:8000/join#K7MP-2XQA.
 * Anything else, such as a payment code or another website, gives null.
 */
export function readQr(text: string): JoinOffer | null {
  const match = /^(https?:\/\/[^/\s?#]+)\/join#([^\s#]+)$/i.exec(text.trim());
  return match ? readOffer({ hub: match[1], code: match[2] }) : null;
}

/** "http://100.64.1.2:8000" → "100.64.1.2:8000", to show to people. */
export function hubName(hubUrl: string): string {
  return hubUrl.replace(/^https?:\/\//, '');
}
