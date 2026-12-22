import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { TaskManager } from '@/components/device/TaskManager';
import type { Device, ProcessInfo } from '@/lib/api/types';
import { MAX_PROCESS_ROWS } from '@/lib/processes';

jest.mock('react-native', () => ({
  ActivityIndicator: () => null,
  StyleSheet: { create: (styles: unknown) => styles },
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('lucide-react-native', () => ({}));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
jest.mock('@/constants/theme', () => ({ colors: {}, spacing: {} }));
jest.mock('@/components/actions/ActionFlowProvider', () => ({
  useActionFlow: () => ({ run: jest.fn() }),
}));
jest.mock('@/components/SectionHeader', () => ({
  SectionHeader: ({ right }: { right?: ReactNode }) => <div>{right}</div>,
}));
jest.mock('@/components/QueryView', () => ({
  QueryView: ({ children }: { children: () => ReactNode }) => <div>{children()}</div>,
}));
jest.mock('@/components/ui', () => {
  const surface = ({ blur = true, children }: { blur?: boolean; children?: ReactNode }) => (
    <div data-blur={String(blur)}>{children}</div>
  );
  return {
    AppText: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
    EmptyState: () => null,
    GlassCard: surface,
    GlassButton: ({ blur = true, label }: { blur?: boolean; label: string }) => (
      <button data-blur={String(blur)}>{label}</button>
    ),
    SearchField: () => null,
    SegmentedControl: () => null,
    Skeleton: () => null,
  };
});

function render(count: number): string {
  const data = Array.from({ length: count }, (_, index) => ({
    pid: index + 1,
    name: `app${index + 1}.exe`,
    cpu_percent: 0,
    mem_mb: 10,
  })) as ProcessInfo[];
  const processes = { data, error: null } as Parameters<typeof TaskManager>[0]['processes'];
  const device = { id: 'legion', name: 'legion', kind: 'laptop', online: true } as Device;
  return renderToStaticMarkup(
    <TaskManager device={device} processes={processes} now={new Date()} />,
  );
}

const rows = (html: string) => html.match(/<button/g)?.length ?? 0;

describe('TaskManager', () => {
  it('draws only the first rows of a long list and says so', () => {
    const html = render(315);
    expect(rows(html)).toBe(MAX_PROCESS_ROWS);
    expect(html).toContain('315 open');
    expect(html).toContain('Showing 30 of 315');
  });

  it('uses no live blur in the list: hundreds of them froze a real phone', () => {
    expect(render(315)).not.toContain('data-blur="true"');
  });

  it('shows a short list whole, without the note', () => {
    const html = render(5);
    expect(rows(html)).toBe(5);
    expect(html).not.toContain('Showing');
  });
});
