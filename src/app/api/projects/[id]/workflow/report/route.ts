import { NextRequest, NextResponse } from 'next/server';

import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { withAuth } from '@/lib/auth/with-auth';
import { compileDocxMethodProfile } from '@/lib/docx-method-profile';
import { readCalculationWorkbook } from '@/lib/onlyoffice-calculation-store';
import { adoptReportDraft, readProjectReport } from '@/lib/project-document-files';
import { canMutateReportDraft } from '@/lib/project-workflow-domain';
import {
  composeEditableReport,
  hasManagedReportRegions,
  refreshManagedReport,
} from '@/lib/report-draft-composer';
import { buildContentPayload } from '@/lib/report-content-payload';
import { getContentVersionsByIds } from '@/lib/repositories/content-version-repo';
import {
  assertProjectWorkflowAccess,
  getProjectSolutionBinding,
  updateProjectContentSelection,
} from '@/lib/repositories/project-workflow-repo';
import { getSolutionVersion } from '@/lib/repositories/solution-version-repo';
import { readStoredAsset } from '@/lib/solution-file-store';
import { preflightWorkbook } from '@/lib/xlsx-output-contract';
import {
  getCompiledProfileDescriptor,
  isSolutionContractV2,
  parseSolutionContract,
} from '@/lib/solution-contract';

function assertAccess(
  session: { tenantId: string; userId: string; role: string },
  projectId: string,
  access: 'read' | 'operate',
): void {
  assertProjectWorkflowAccess({
    tenantId: session.tenantId,
    projectId,
    userId: session.userId,
    role: session.role,
    access,
  });
}

export const GET = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
  try {
    assertAccess(session, projectId, 'read');
    return NextResponse.json({
      status: hasManagedReportRegions(readProjectReport(session.tenantId, projectId))
        ? 'managed'
        : 'template',
    });
  } catch (error) {
    return workflowApiError(error);
  }
});

export const POST = withAuth(async (
  request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
  try {
    assertAccess(session, projectId, 'operate');
  } catch (error) {
    return workflowApiError(error);
  }

  let binding = getProjectSolutionBinding(session.tenantId, projectId);
  if (!binding) return NextResponse.json({ error: '请先绑定机构方案' }, { status: 409 });
  if (!canMutateReportDraft(binding.workflowState)) {
    return NextResponse.json({ error: '当前审核状态不允许生成或刷新报告' }, { status: 409 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    mode?: unknown;
    contentVersionIds?: unknown;
  };
  const mode = body.mode === 'refresh' ? 'refresh' : 'reapply';
  const requestedContentIds = Array.isArray(body.contentVersionIds)
    ? body.contentVersionIds.filter((id): id is string => typeof id === 'string')
    : binding.contentVersionIds;

  if (JSON.stringify(requestedContentIds) !== JSON.stringify(binding.contentVersionIds)) {
    try {
      binding = updateProjectContentSelection({
        tenantId: session.tenantId,
        projectId,
        contentVersionIds: requestedContentIds,
        updatedBy: session.userId,
      });
    } catch (error) {
      return workflowApiError(error);
    }
  }

  const solution = getSolutionVersion(session.tenantId, binding.solutionVersionId);
  const parsedContract = parseSolutionContract(solution?.contract);
  const profile = solution
    ? getCompiledProfileDescriptor(solution.contract, binding.methodSelection)
    : null;
  const wordTemplate = isSolutionContractV2(parsedContract) ? profile?.word : solution?.word;
  if (!solution?.word) return NextResponse.json({ error: '绑定方案的 Word 母版不存在' }, { status: 422 });
  if (!wordTemplate) return NextResponse.json({ error: '所选方法组合的 Word 模板不存在' }, { status: 422 });
  const contents = getContentVersionsByIds(session.tenantId, binding.contentVersionIds);
  if (contents.length !== binding.contentVersionIds.length) {
    return NextResponse.json({ error: '项目选择的内容版本不存在' }, { status: 422 });
  }

  try {
    const calculationBytes = readCalculationWorkbook(session.tenantId, projectId);
    const { extraction, preflight } = preflightWorkbook(
      calculationBytes,
      binding.methodProfileId ? { selectedMethods: binding.methodSelection } : undefined,
    );
    if (!preflight.ok) throw new Error('测算工作簿预检未通过，不能生成或刷新报告');
    const templateBytes = isSolutionContractV2(parsedContract)
      ? compileDocxMethodProfile({
          templateBytes: readStoredAsset(solution.word),
          selectedMethods: binding.methodSelection,
        }).bytes
      : readStoredAsset(wordTemplate);
    const rendered = composeEditableReport({
      templateBytes,
      extraction,
      content: buildContentPayload(contents, { methodReason: binding.methodReason }),
    });
    const nextReport = mode === 'refresh'
      ? refreshManagedReport({
          currentReportBytes: readProjectReport(session.tenantId, projectId),
          renderedReportBytes: rendered,
        })
      : rendered;
    const result = adoptReportDraft(session.tenantId, projectId, nextReport);
    return NextResponse.json({ ...result, status: 'managed', mode });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : '报告生成或刷新失败',
    }, { status: 422 });
  }
});
