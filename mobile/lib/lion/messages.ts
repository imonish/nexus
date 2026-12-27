/**
 * What the app and the lion page (stage/bridge.js) say to each other. The page
 * draws and nothing else, so its messages are checked like any other input.
 */

/** Which Home the lion lives in: a night portrait, a daylight profile, or points of light. */
export type LionView = 'a' | 'b' | 'c';

export type StageState = {
  view: LionView;
  /** False while the hub can't be reached: the light goes out, only the eyes stay. */
  live: boolean;
  /** True while the mic is held: the lion turns into a ring that moves with the voice. */
  talking: boolean;
  /** The last quick scene, which changes the light. */
  scene: string | null;
  /** Time of day for the sun in Daylight, 0 to 24. */
  hour: number;
  /** Text the lion's hairs form, for example "82%". */
  shape: string | null;
  /** False when nobody can see it, so it costs no battery. */
  running: boolean;
  /** The phone asks for less motion. */
  still: boolean;
  /** Where the screen leaves room, in px from the top: under the header, under the title, above the panel. */
  top: number;
  hi: number;
  low: number;
};

export type StageMessage =
  | { type: 'hello' }
  | { type: 'ready' }
  | { type: 'failed'; reason: string }
  | { type: 'slow' }
  | { type: 'hour'; hour: number }
  | { type: 'day'; day: boolean }
  | { type: 'mid'; y: number };

/** Turns a message from the page into something the app can trust, or null. */
export function parseStageMessage(text: unknown): StageMessage | null {
  if (typeof text !== 'string' || text.length > 1_000) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { type, hour, day, y, reason } = data as Record<string, unknown>;
  switch (type) {
    case 'hello':
    case 'ready':
    case 'slow':
      return { type };
    case 'failed':
      return { type, reason: typeof reason === 'string' ? reason.slice(0, 200) : 'unknown' };
    case 'hour':
      return typeof hour === 'number' && hour >= 0 && hour <= 24 ? { type, hour } : null;
    case 'day':
      return typeof day === 'boolean' ? { type, day } : null;
    case 'mid':
      return typeof y === 'number' && Number.isFinite(y) ? { type, y } : null;
    default:
      return null;
  }
}

/** The JavaScript that hands the state to the page. JSON can't break out of it. */
export function stateScript(state: StageState): string {
  // "<" is escaped so a name can never look like the end of a script tag.
  const json = JSON.stringify(state).replace(/</g, '\\u003c');
  return `window.NexusLion&&window.NexusLion.set(${json});true;`;
}
