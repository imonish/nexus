import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import FindPhoneScreen from '@/app/find-phone';
import { ApiError } from '@/lib/api/errors';

const mockLocation = jest.fn();
const PHONE = {
  id: 'phone',
  name: 'phone',
  kind: 'phone',
  online: true,
  last_seen: '2026-12-22T14:00:00Z',
  battery: null,
};

jest.mock('react-native', () => ({
  Linking: {},
  Platform: { OS: 'android' },
  StyleSheet: { create: (styles: unknown) => styles },
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('expo-location', () => ({}));
jest.mock('expo-router', () => ({ router: {}, useLocalSearchParams: () => ({ id: 'phone' }) }));
jest.mock('lucide-react-native', () => ({}));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({}) }));
jest.mock('@/components/actions/ActionFlowProvider', () => ({
  useActionFlow: () => ({ run: jest.fn() }),
}));
jest.mock('@/components/device/Vitals', () => ({ BatteryReadout: () => null }));
jest.mock('@/components/find/PhoneMap', () => ({ PhoneMap: () => <div>map</div> }));
jest.mock('@/components/Screen', () => ({
  Screen: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
jest.mock('@/components/QueryView', () => ({
  QueryView: ({
    query,
    loadingError,
    children,
  }: {
    query: { data?: unknown };
    loadingError?: ReactNode;
    children: (data: unknown) => ReactNode;
  }) => <div>{query.data ? children(query.data) : loadingError}</div>,
}));
jest.mock('@/components/ui', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    AppText: Box,
    GlassCard: Box,
    GlassPill: () => null,
    Skeleton: () => null,
    EmptyState: ({ title }: { title: string }) => <p>{title}</p>,
    GlassButton: ({ label }: { label: string }) => <button>{label}</button>,
    useToast: () => ({ show: jest.fn() }),
  };
});
jest.mock('@/constants/theme', () => ({ radii: {}, spacing: {} }));
jest.mock('@/lib/hooks/queries', () => ({
  useDevices: () => ({ data: [PHONE] }),
  useLocation: () => mockLocation(),
}));
jest.mock('@/lib/hooks/useNow', () => ({ useNow: () => new Date('2026-12-22T14:00:05Z') }));
jest.mock('@/lib/hooks/useRefresh', () => ({ useRefresh: () => ({}) }));

describe('Find my phone', () => {
  it('can still ring a phone that has shared no location', () => {
    mockLocation.mockReturnValue({ error: new ApiError('no_location', 'No location', 404) });
    const html = renderToStaticMarkup(<FindPhoneScreen />);
    expect(html).toContain('No location yet');
    expect(html).toContain('<button>Ring</button>');
    expect(html).not.toContain('Directions');
  });

  it('shows the map, Ring and Directions when there is a location', () => {
    mockLocation.mockReturnValue({
      data: { lat: 51.5, lng: -0.12, accuracy_m: 15, updated_at: '2026-12-22T14:00:00Z' },
    });
    const html = renderToStaticMarkup(<FindPhoneScreen />);
    expect(html).toContain('map');
    expect(html).toContain('<button>Ring</button>');
    expect(html).toContain('<button>Directions</button>');
  });
});
