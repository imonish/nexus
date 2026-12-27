import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { HomeHeader } from '@/components/home/HomeHeader';

type Box = { children?: ReactNode; accessibilityLabel?: string };

jest.mock('react-native', () => ({
  StyleSheet: { create: (styles: unknown) => styles },
  View: ({ children }: Box) => <div>{children}</div>,
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: ({ children }: Box) => <div>{children}</div> },
  cancelAnimation: jest.fn(),
  useAnimatedStyle: () => ({}),
  useReducedMotion: () => true,
  useSharedValue: () => ({ get: () => 1, set: jest.fn() }),
  withRepeat: jest.fn(),
  withTiming: jest.fn(),
}));
jest.mock('@/constants/layout', () => ({ HOME_PADDING: 0 }));
jest.mock('@/components/home/InkContext', () => ({ useInk: () => ({}) }));
jest.mock('@/components/ui', () => ({
  AppText: ({ children }: Box) => <span>{children}</span>,
  PressableScale: ({ children, accessibilityLabel }: Box) => (
    <button aria-label={accessibilityLabel}>{children}</button>
  ),
}));

const draw = (onLeaveDemo: (() => void) | null, live = true) =>
  renderToStaticMarkup(
    <HomeHeader top={0} live={live} onLeaveDemo={onLeaveDemo} onRefresh={jest.fn()} />,
  );

describe('the top of Home', () => {
  it('never calls sample data live, and offers the way out', () => {
    const html = draw(jest.fn());
    expect(html).toContain('Sample data');
    expect(html).toContain('Connect your laptop');
    expect(html).not.toContain('Live');
  });

  it('says whether a real hub answers', () => {
    expect(draw(null)).toContain('Live');
    expect(draw(null, false)).toContain('Reconnecting');
    expect(draw(null)).not.toContain('Sample data');
  });
});
