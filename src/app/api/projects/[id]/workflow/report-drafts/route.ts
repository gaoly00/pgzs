import { NextRequest, NextResponse } from 'next/server';

import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { withAuth } from '@/lib/auth/with-auth';
import { forceSaveOnlyOfficeDocument } from '@/lib/onlyoffice-force-save';
import { getCalculationDocumentKey, readCalculationWorkbook } from '@/lib/onlyoffice-calculation-store';
import { canMutateReportDraft } from '@/lib/project-workflow-domain';
import { createReportDraft, listReportDrafts } from '@/lib/report-draft-composer';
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

function assertOperate(session: { tenantId: string; userId: string; role: string }, projectId: string): void {
  assertProjectWorkflowAccess({
    tenantId: session.tenantId,
    projectId,
    userId: session.userId,
    role: session.role,
    access: 'operate',
  });
}

export const GET = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
  try {
    assertOperate(session, projectId);
    return NextResponse.json({ drafts: listReportDrafts(session.tenantId, projectId) });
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
    assertOperate(session, projectId);
  } catch (error) {
    return workflowApiError(error);
  }

  let binding = getProjectSolutionBinding(session.tenantId, projectId);
  if (!binding) return NextResponse.json({ error: '请先绑定机构方案' }, { status: 409 });
  if (!canMutateReportDraft(binding.workflowState)) {
    return NextResponse.json({ error: '当前审核状态不允许生成新的报告草稿' }, { status: 409 });
  }

  const body = (await request.json().catch(() => ({}))) as { contentVersionIds?: unknown };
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
    try {
      await forceSaveOnlyOfficeDocument({
        key: getCalculationDocumentKey(session.tenantId, projectId),
      });
    } catch (error) {
      return NextResponse.json({
        error: error instanceof Error ? error.message : '导出报告前保存计算表失败',
      }, { status: 409 });
    }
    const calculationBytes = readCalculationWorkbook(session.tenantId, projectId);
    const { extraction, preflight } = preflightWorkbook(
      calculationBytes,
      binding.methodProfileId ? { selectedMethods: binding.methodSelection } : undefined,
    );
    const draft = createReportDraft({
      tenantId: session.tenantId,
      projectId,
      templateBytes: readStoredAsset(wordTemplate),
      calculationBytes,
      extraction,
      preflight,
      content: buildContentPayload(contents, { methodReason: binding.methodReason }),
      contentVersionIds: binding.contentVersionIds,
    });
    return NextResponse.json({ draft }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : '报告草稿生成失败' }, { status: 422 });
  }
});
