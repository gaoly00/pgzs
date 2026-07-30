import { NextRequest, NextResponse } from 'next/server';

import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { withAuth } from '@/lib/auth/with-auth';
import { readCalculationWorkbook } from '@/lib/onlyoffice-calculation-store';
import { adoptReportDraft } from '@/lib/project-document-files';
import { canMutateReportDraft } from '@/lib/project-workflow-domain';
import { readReportDraft, readReportDraftDescriptor } from '@/lib/report-draft-composer';
import { buildContentPayload } from '@/lib/report-content-payload';
import { getContentVersionsByIds } from '@/lib/repositories/content-version-repo';
import { assertProjectWorkflowAccess, getProjectSolutionBinding } from '@/lib/repositories/project-workflow-repo';
import { getSolutionVersion } from '@/lib/repositories/solution-version-repo';
import { sha256 } from '@/lib/solution-file-store';

export const POST = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string; draftId: string }> },
) => {
  const { id: projectId, draftId } = await params;
  try {
    assertProjectWorkflowAccess({
      tenantId: session.tenantId,
      projectId,
      userId: session.userId,
      role: session.role,
      access: 'operate',
    });
  } catch (error) {
    return workflowApiError(error);
  }
  const binding = getProjectSolutionBinding(session.tenantId, projectId);
  if (!binding) return NextResponse.json({ error: '请先绑定机构方案' }, { status: 409 });
  if (!canMutateReportDraft(binding.workflowState)) {
    return NextResponse.json({ error: '当前审核状态不允许采用报告草稿' }, { status: 409 });
  }
  try {
    const draft = readReportDraftDescriptor(session.tenantId, projectId, draftId);
    const solution = getSolutionVersion(session.tenantId, binding.solutionVersionId);
    const contents = getContentVersionsByIds(session.tenantId, binding.contentVersionIds);
    const content = buildContentPayload(contents);
    const currentCalculationHash = sha256(readCalculationWorkbook(session.tenantId, projectId));
    const sameContentSelection = JSON.stringify(draft.contentVersionIds) === JSON.stringify(binding.contentVersionIds);
    const sameSources = currentCalculationHash === draft.sourceHashes.calculation
      && solution?.word?.sha256 === draft.sourceHashes.template
      && sha256(Buffer.from(JSON.stringify(content))) === draft.sourceHashes.content;
    if (!sameContentSelection || contents.length !== binding.contentVersionIds.length || !sameSources) {
      return NextResponse.json({ error: '报告草稿来源已过期，请基于当前测算和内容重新生成' }, { status: 409 });
    }
    const result = adoptReportDraft(
      session.tenantId,
      projectId,
      readReportDraft(session.tenantId, projectId, draftId),
    );
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : '报告草稿采用失败' }, { status: 404 });
  }
});
