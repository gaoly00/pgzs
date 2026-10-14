import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectCalculationWorkspace } from './project-calculation-workspace';
import { ProjectReportWorkspace } from '@/app/(dashboard)/projects/[id]/report/page';
import { apiGet, apiPost } from '@/lib/api-client';
import { loadOnlyOfficeScript } from '@/lib/onlyoffice-client';

vi.mock('@/components/auth/require-role', () => ({
  useCurrentUser: () => ({ user: { userId: 'valuer-1', role: 'valuer' }, loading: false }),
}));

vi.mock('@/components/workspace/project-solution-gate', async () => {
  const React = await import('react');
  return {
    ProjectSolutionGate: ({ onReady }: { onReady: (value: unknown) => void }) => {
      React.useEffect(() => {
        onReady({
          binding: { workflowState: 'working', contentVersionIds: [] },
          solutionVersion: { name: 'Test solution', versionNumber: 1 },
          contentVersions: [],
        });
      }, [onReady]);
      return null;
    },
  };
});

vi.mock('@/lib/api-client', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
}));

vi.mock('@/lib/onlyoffice-client', () => ({
  loadOnlyOfficeScript: vi.fn(),
}));

vi.mock('@/store', () => ({
  useSmartValStore: (selector: (state: { projects: unknown[] }) => unknown) => selector({ projects: [] }),
}));

const editorConstructor = vi.fn();

function editorConfig(kind: 'excel' | 'word') {
  return {
    documentServerUrl: 'http://onlyoffice.test',
    config: {
      document: { key: `${kind}-document`, permissions: { edit: true } },
      editorConfig: { mode: 'edit' },
    },
  };
}

function workflow(workflowState = 'working') {
  return {
    binding: { workflowState },
    submissions: [],
    issues: [],
    currentHashes: null,
  };
}

function countRequests(fragment: string) {
  return vi.mocked(apiGet).mock.calls.filter(([url]) => String(url).endsWith(fragment)).length;
}

describe('project OnlyOffice workspace lifecycle', () => {
  beforeEach(() => {
    editorConstructor.mockClear();
    vi.mocked(apiGet).mockReset();
    vi.mocked(apiPost).mockReset();
  });

  it('keeps the Excel editor alive across a tab switch', async () => {
    vi.mocked(apiGet).mockImplementation(async (url: string) => {
      if (url.endsWith('/workflow')) return { ok: true, data: workflow() } as never;
      if (url.includes('/onlyoffice/calculation/config')) return { ok: true, data: editorConfig('excel') } as never;
      throw new Error(`Unexpected GET ${url}`);
    });
    vi.mocked(apiPost).mockResolvedValue({ ok: true, data: { restoredCells: 0 } } as never);

    const { rerender } = render(<ProjectCalculationWorkspace projectId="project-1" active />);

    await waitFor(() => expect(editorConstructor).toHaveBeenCalledTimes(1));
    expect(countRequests('/onlyoffice/calculation/config')).toBe(1);

    rerender(<ProjectCalculationWorkspace projectId="project-1" active={false} />);
    rerender(<ProjectCalculationWorkspace projectId="project-1" active />);

    await waitFor(() => expect(countRequests('/workflow')).toBe(2));
    expect(editorConstructor).toHaveBeenCalledTimes(1);
    expect(countRequests('/onlyoffice/calculation/config')).toBe(1);
  });

  it('keeps the Word editor alive across a tab switch', async () => {
    vi.mocked(apiGet).mockImplementation(async (url: string) => {
      if (url.endsWith('/workflow')) return { ok: true, data: workflow() } as never;
      if (url.includes('/onlyoffice/config?forceOpen=1')) return { ok: true, data: editorConfig('word') } as never;
      if (url.includes('/api/institution/content')) return { ok: true, data: { contents: [] } } as never;
      if (url.includes('/workflow/report')) return { ok: true, data: { status: 'template' } } as never;
      throw new Error(`Unexpected GET ${url}`);
    });

    const { rerender } = render(<ProjectReportWorkspace projectId="project-1" active />);

    await waitFor(() => expect(editorConstructor).toHaveBeenCalledTimes(1));
    expect(countRequests('/onlyoffice/config?forceOpen=1')).toBe(1);

    rerender(<ProjectReportWorkspace projectId="project-1" active={false} />);
    rerender(<ProjectReportWorkspace projectId="project-1" active />);

    await waitFor(() => expect(countRequests('/workflow')).toBe(2));
    expect(editorConstructor).toHaveBeenCalledTimes(1);
    expect(countRequests('/onlyoffice/config?forceOpen=1')).toBe(1);
  });

  it('rebuilds the Excel editor when the workflow changes its editing context', async () => {
    let workflowReads = 0;
    vi.mocked(apiGet).mockImplementation(async (url: string) => {
      if (url.endsWith('/workflow')) {
        workflowReads += 1;
        return { ok: true, data: workflow(workflowReads === 1 ? 'working' : 'review_pending') } as never;
      }
      if (url.includes('/onlyoffice/calculation/config')) return { ok: true, data: editorConfig('excel') } as never;
      throw new Error(`Unexpected GET ${url}`);
    });
    vi.mocked(apiPost).mockResolvedValue({ ok: true, data: { restoredCells: 0 } } as never);

    const { rerender } = render(<ProjectCalculationWorkspace projectId="project-1" active />);

    await waitFor(() => expect(editorConstructor).toHaveBeenCalledTimes(1));
    rerender(<ProjectCalculationWorkspace projectId="project-1" active={false} />);
    rerender(<ProjectCalculationWorkspace projectId="project-1" active />);

    await waitFor(() => expect(editorConstructor).toHaveBeenCalledTimes(2));
    expect(countRequests('/onlyoffice/calculation/config')).toBe(2);
  });
});

vi.mocked(loadOnlyOfficeScript).mockImplementation(async () => {
  window.DocsAPI = { DocEditor: editorConstructor } as never;
});
