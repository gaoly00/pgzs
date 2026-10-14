import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const forceSaveOnlyOfficeDocument = vi.fn();
const getCalculationDocumentKey = vi.fn();
const readCalculationWorkbook = vi.fn();
const canMutateReportDraft = vi.fn();
const listReportDrafts = vi.fn();
const createReportDraft = vi.fn();
const buildContentPayload = vi.fn();
const getContentVersionsByIds = vi.fn();
const assertProjectWorkflowAccess = vi.fn();
const getProjectSolutionBinding = vi.fn();
const updateProjectContentSelection = vi.fn();
const getSolutionVersion = vi.fn();
const readStoredAsset = vi.fn();
const preflightWorkbook = vi.fn();
const getCompiledProfileDescriptor = vi.fn();
const isSolutionContractV2 = vi.fn();
const parseSolutionContract = vi.fn();
const withAuth = vi.fn((handler) => handler);

vi.mock('@/lib/auth/with-auth', () => ({ withAuth }));
vi.mock('@/lib/onlyoffice-force-save', () => ({ forceSaveOnlyOfficeDocument }));
vi.mock('@/lib/onlyoffice-calculation-store', () => ({
  getCalculationDocumentKey,
  readCalculationWorkbook,
}));
vi.mock('@/lib/project-workflow-domain', () => ({ canMutateReportDraft }));
vi.mock('@/lib/report-draft-composer', () => ({ createReportDraft, listReportDrafts }));
vi.mock('@/lib/report-content-payload', () => ({ buildContentPayload }));
vi.mock('@/lib/repositories/content-version-repo', () => ({ getContentVersionsByIds }));
vi.mock('@/lib/repositories/project-workflow-repo', () => ({
  assertProjectWorkflowAccess,
  getProjectSolutionBinding,
  updateProjectContentSelection,
}));
vi.mock('@/lib/repositories/solution-version-repo', () => ({ getSolutionVersion }));
vi.mock('@/lib/solution-file-store', () => ({ readStoredAsset }));
vi.mock('@/lib/xlsx-output-contract', () => ({ preflightWorkbook }));
vi.mock('@/lib/solution-contract', () => ({
  getCompiledProfileDescriptor,
  isSolutionContractV2,
  parseSolutionContract,
}));
vi.mock('@/lib/api/workflow-api-errors', () => ({
  workflowApiError: (error: unknown) => error instanceof Response ? error : new Response('error', { status: 400 }),
}));

describe('report drafts route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    assertProjectWorkflowAccess.mockImplementation(() => undefined);
    getProjectSolutionBinding.mockReturnValue({
      workflowState: 'working',
      solutionVersionId: 'solution-1',
      contentVersionIds: ['content-1'],
      methodSelection: [],
      methodReason: null,
    });
    canMutateReportDraft.mockReturnValue(true);
    getCalculationDocumentKey.mockReturnValue('calculation-key');
    forceSaveOnlyOfficeDocument.mockResolvedValue('saved');
    readCalculationWorkbook.mockReturnValue(Buffer.from('xlsx'));
    preflightWorkbook.mockReturnValue({
      extraction: { scalars: {}, blocks: {}, issues: [] },
      preflight: { ok: true, issues: [] },
    });
    getContentVersionsByIds.mockReturnValue([{ id: 'content-1' }]);
    getSolutionVersion.mockReturnValue({ word: Buffer.from('word'), contract: null });
    parseSolutionContract.mockReturnValue(null);
    isSolutionContractV2.mockReturnValue(false);
    readStoredAsset.mockReturnValue(Buffer.from('template'));
    buildContentPayload.mockReturnValue({ payload: true });
    createReportDraft.mockReturnValue({ id: 'draft-1' });
    listReportDrafts.mockReturnValue([]);
    getCompiledProfileDescriptor.mockReturnValue(null);
    updateProjectContentSelection.mockImplementation(({ contentVersionIds }) => ({
      workflowState: 'working',
      solutionVersionId: 'solution-1',
      contentVersionIds,
      methodSelection: [],
      methodReason: null,
    }));
  });

  it('forces a calculation save before generating report drafts', async () => {
    const { POST } = await import('./route');
    const request = new NextRequest('http://localhost/api/projects/project-1/workflow/report-drafts', {
      method: 'POST',
      body: JSON.stringify({ contentVersionIds: ['content-1'] }),
    });

    const response = await (POST as any)(
      request,
      { tenantId: 'tenant-1', userId: 'user-1', role: 'valuer', username: 'valuer' } as any,
      { params: Promise.resolve({ id: 'project-1' }) } as any,
    );
    expect(response.status).toBe(201);
    expect(forceSaveOnlyOfficeDocument).toHaveBeenCalledWith({ key: 'calculation-key' });
    expect(forceSaveOnlyOfficeDocument.mock.invocationCallOrder[0]).toBeLessThan(readCalculationWorkbook.mock.invocationCallOrder[0]);
  });
});
