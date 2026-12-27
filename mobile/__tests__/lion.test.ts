import { readFileSync } from 'node:fs';

import { fontFamilyFor, fontStyle } from '@/constants/fonts';
import type { Device } from '@/lib/api/types';
import { parseStageMessage, stateScript, type StageState } from '@/lib/lion/messages';
import { beginLionStart, endLionStart, useLion } from '@/lib/lion/store';
import { awakeSummary, clockText, sortDevices } from '@/lib/lion/summary';

// A plain Node script, so it is loaded the Node way.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildStage, TARGET } = require('../scripts/build-stage') as {
  buildStage: () => string;
  TARGET: string;
};

jest.mock('@/lib/preferences', () => {
  const saved = new Map<string, string>();
  return {
    readPreference: (key: string) => saved.get(key) ?? null,
    writePreference: (key: string, value: string) => saved.set(key, value),
  };
});

const device = (name: string, online: boolean, kind = 'laptop') =>
  ({ id: name, name, online, kind }) as Device;

const state: StageState = {
  view: 'a',
  live: true,
  talking: false,
  scene: null,
  hour: 9,
  shape: null,
  running: true,
  still: false,
  top: 60,
  hi: 120,
  low: 480,
};

describe('the lion page', () => {
  it('is packed from the newest files in stage/', () => {
    // Not toBe(): a difference would print three megabytes.
    expect(readFileSync(TARGET, 'utf8') === buildStage()).toBe(true);
  });

  it('can load nothing from the internet', () => {
    const page = buildStage();
    expect(page).toContain("default-src 'none'");
    expect(page).not.toMatch(/(src|href)\s*=\s*["']https?:/);
  });

  it('only gets messages through that make sense', () => {
    expect(parseStageMessage('{"type":"ready"}')).toEqual({ type: 'ready' });
    expect(parseStageMessage('{"type":"hour","hour":7.5}')).toEqual({ type: 'hour', hour: 7.5 });
    expect(parseStageMessage('{"type":"hour","hour":99}')).toBeNull();
    expect(parseStageMessage('{"type":"mid","y":"12"}')).toBeNull();
    expect(parseStageMessage('{"type":"open","url":"https://example.com"}')).toBeNull();
    expect(parseStageMessage('not json')).toBeNull();
    expect(parseStageMessage({ type: 'ready' })).toBeNull();
  });

  it('is told the state as data, never as code', () => {
    const script = stateScript({ ...state, scene: '</script><script>alert(1)' });
    expect(script).not.toContain('</script>');
    expect(script.startsWith('window.NexusLion&&window.NexusLion.set({')).toBe(true);
  });
});

describe('starting the live lion', () => {
  beforeEach(() => useLion.getState().setMotion('live'));

  it('falls back to a picture after two starts that never finished', () => {
    expect(beginLionStart()).toBe(true);
    expect(beginLionStart()).toBe(true);
    expect(beginLionStart()).toBe(false);
    expect(useLion.getState().motion).toBe('still');
  });

  it('forgets a bad start once one works, or when it is switched on again', () => {
    beginLionStart();
    beginLionStart();
    endLionStart();
    expect(beginLionStart()).toBe(true);
    beginLionStart();
    beginLionStart();
    useLion.getState().setMotion('live');
    expect(beginLionStart()).toBe(true);
  });
});

describe('words on Home', () => {
  it('says how many devices are awake', () => {
    const [legion, yoga, phone] = [
      device('Legion', true),
      device('Yoga', true),
      device('Phone', true, 'phone'),
    ];
    const asleep = { ...yoga, online: false };
    expect(awakeSummary([legion, yoga, phone], true)).toBe('All three devices are awake.');
    expect(awakeSummary([legion, phone], true)).toBe('Both devices are awake.');
    expect(awakeSummary([legion, asleep, phone], true)).toBe('2 of 3 devices are awake.');
    expect(awakeSummary([asleep], true)).toBe('Yoga is offline.');
    expect(awakeSummary([], true)).toBe('No devices yet.');
    expect(awakeSummary([legion], false)).toBe('Looking for your hub.');
    expect(awakeSummary(undefined, true)).toBe('Looking for your devices.');
  });

  it('puts laptops first, and the ones that are on before the ones that are off', () => {
    const list = [device('Phone', true, 'phone'), device('Yoga', false), device('Zed', true)];
    expect(sortDevices(list).map(({ name }) => name)).toEqual(['Zed', 'Yoga', 'Phone']);
  });

  it('shows the time of the sun', () => {
    expect(clockText(7.75)).toBe('07:45');
    expect(clockText(5.4)).toBe('05:24');
    expect(clockText(23.999)).toBe('00:00');
  });
});

describe('the font', () => {
  it('has a file for each weight the app uses', () => {
    expect(fontFamilyFor('200')).toBe('HostGrotesk-Light');
    expect(fontFamilyFor(undefined)).toBe('HostGrotesk-Regular');
    expect(fontFamilyFor('500')).toBe('HostGrotesk-Medium');
    expect(fontFamilyFor('bold')).toBe('HostGrotesk-SemiBold');
    // Android would thicken a bold file again if the weight stayed on it.
    expect(fontStyle('600')).toEqual({ fontFamily: 'HostGrotesk-SemiBold', fontWeight: 'normal' });
  });
});
