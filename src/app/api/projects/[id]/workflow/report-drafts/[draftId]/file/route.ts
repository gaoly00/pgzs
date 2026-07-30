import { NextRequest, NextResponse } from 'next/server';

import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { withAuth } from '@/lib/auth/with-auth';
import { readReportDraft } from '@/lib/report-draft-composer';
import { assertProjectWorkflowAccess } from '@/lib/repositories/project-workflow-repo';

export const GET = withAuth(async (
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
  try {
    return new Response(new Uint8Array(readReportDraft(session.tenantId, projectId, draftId)), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="report-draft-${draftId}.docx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: '报告草稿不存在' }, { status: 404 });
  }
});
