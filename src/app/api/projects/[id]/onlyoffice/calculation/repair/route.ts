import { NextRequest, NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import { repairCalculationWorkbookCompatibilityArtifacts } from '@/lib/onlyoffice-calculation-store';
import { resolveOnlyOfficeProjectAccess } from '@/lib/onlyoffice-access';

export const POST = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
  const accessPolicy = resolveOnlyOfficeProjectAccess(session.tenantId, projectId, session.userId);
  if (!accessPolicy) {
    return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  }
  if (!accessPolicy.canEditCalculation) {
    return NextResponse.json({ error: '当前状态不允许修复测算工作簿' }, { status: 403 });
  }

  try {
    const restoredCells = repairCalculationWorkbookCompatibilityArtifacts(
      session.tenantId,
      projectId,
    );
    return NextResponse.json({ restoredCells });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : '测算工作簿修复失败',
    }, { status: 422 });
  }
});
