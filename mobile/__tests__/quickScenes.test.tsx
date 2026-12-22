import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { QuickScenes } from '@/components/home/QuickScenes';
import { sceneLook } from '@/constants/scenes';
import type { Device, SceneInfo } from '@/lib/api/types';

jest.mock('react-native', () => ({
  ActivityIndicator: () => null,
  StyleSheet: { create: (styles: unknown) => styles },
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('lucide-react-native', () => {
  const Icon = () => null;
  return {
    Clapperboard: Icon,
    Gamepad2: Icon,
    House: Icon,
    Moon: Icon,
    Play: Icon,
    Sparkles: Icon,
    Target: Icon,
  };
});
jest.mock('@/constants/theme', () => ({
  colors: { glass: {} },
  radii: { card: 24 },
  spacing: {},
  withAlpha: (color: string) => color,
}));
jest.mock('@/components/actions/ActionFlowProvider', () => ({
  useActionFlow: () => ({ run: jest.fn() }),
}));
jest.mock('@/components/SectionHeader', () => ({
  SectionHeader: ({ title, right }: { title: string; right?: ReactNode }) => (
    <h2>
      {title}
      {right}
    </h2>
  ),
}));
jest.mock('@/components/ui', () => ({
  AppText: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  GlassSurface: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  PressableScale: ({
    children,
    disabled,
    accessibilityLabel,
  }: {
    children?: ReactNode;
    disabled?: boolean;
    accessibilityLabel?: string;
  }) => (
    <button disabled={disabled} aria-label={accessibilityLabel}>
      {children}
    </button>
  ),
  Skeleton: () => <i>loading</i>,
}));

const legion = { id: 'legion', name: 'legion', kind: 'laptop', online: true } as Device;
const home: SceneInfo = { id: 'home', steps: ['Open vscode', 'Play music'] };
const more = ['focus', 'movie', 'sleep', 'deep-work'].map((id) => ({ id, steps: ['Open x'] }));

const render = (scenes: SceneInfo[] | undefined, loading = false, devices = [legion]) =>
  renderToStaticMarkup(<QuickScenes devices={devices} scenes={scenes} loading={loading} />);

describe('QuickScenes', () => {
  it("shows the hub's scene, and what it does when there is room", () => {
    const html = render([home]);
    expect(html).toContain('I&#x27;m home');
    expect(html).toContain('Open vscode · Play music');
    expect(html).toContain('on legion');
  });

  it('gives every scene a button, also one it has never heard of', () => {
    const html = render([home, ...more]);
    expect(html.match(/<button/g)).toHaveLength(5);
    expect(html).not.toContain('Open vscode'); // four in a row: only names fit
    expect(sceneLook('deep-work').label).toBe('Deep work');
  });

  it('cannot be pressed while no laptop is online', () => {
    const html = render([home], false, [{ ...legion, online: false }]);
    expect(html).toContain('No laptop online');
    expect(html).toContain('<button disabled');
  });

  it('is not there at all when the hub has no scenes or cannot say', () => {
    expect(render([])).toBe('');
    expect(render(undefined)).toBe('');
    expect(render(undefined, true)).toContain('loading');
  });
});
