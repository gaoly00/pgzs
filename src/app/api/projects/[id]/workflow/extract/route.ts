import { NextRequest, NextResponse } from 'next/server';

import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { withAuth } from '@/lib/auth/with-auth';
import { readCalculationWorkbook } from '@/lib/onlyoffice-calculation-store';
import { assertProjectWorkflowAccess, getProjectSolutionBinding } from '@/lib/repositories/project-workflow-repo';
import { sha256 } from '@/lib/solution-file-store';
import { preflightWorkbook } from '@/lib/xlsx-output-contract';
import { forceSaveOnlyOfficeDocument } from '@/lib/onlyoffice-force-save';

export const POST = withAuth(async (
  request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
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
  if (!getProjectSolutionBinding(session.tenantId, projectId)) {
    return NextResponse.json({ error: '请先绑定已发布的机构方案' }, { status: 409 });
  }
  try {
    const body = await request.json().catch(() => ({})) as { documentKey?: unknown };
    const documentKey = typeof body.documentKey === 'string' ? body.documentKey : '';
    const expectedKeyPrefix = `smartval-calculation-${session.tenantId}-${projectId}-`;
    if (!documentKey.startsWith(expectedKeyPrefix)) {
      return NextResponse.json({ error: '在线 Excel 会话无效，请重新打开测算页面后再试' }, { status: 409 });
    }
    await forceSaveOnlyOfficeDocument({ key: documentKey });
    const bytes = readCalculationWorkbook(session.tenantId, projectId);
    const result = preflightWorkbook(bytes);
    return NextResponse.json({ sourceHash: sha256(bytes), ...result });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : '测算结果提取失败' }, { status: 422 });
  }
});
