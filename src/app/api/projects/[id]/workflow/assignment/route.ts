import { NextRequest, NextResponse } from 'next/server';

import { writeAuditLog } from '@/lib/audit-logger';
import { withAuth } from '@/lib/auth/with-auth';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import {
  assignSubmissionPackage,
  getSubmissionPackage,
} from '@/lib/repositories/project-workflow-repo';

export const PATCH = withAuth(async (
  request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
  const body = (await request.json().catch(() => ({}))) as {
    submissionPackageId?: unknown;
    assigneeId?: unknown;
  };
  if (typeof body.submissionPackageId !== 'string' || typeof body.assigneeId !== 'string') {
    return NextResponse.json({ error: '提交包和审核负责人不能为空' }, { status: 400 });
  }
  const existing = getSubmissionPackage(session.tenantId, body.submissionPackageId);
  if (!existing || existing.projectId !== projectId) {
    return NextResponse.json({ error: '提交包不存在' }, { status: 404 });
  }
  try {
    const submission = assignSubmissionPackage({
      tenantId: session.tenantId,
      submissionPackageId: existing.id,
      assigneeId: body.assigneeId,
      assignedBy: session.userId,
      assignedByRole: session.role,
    });
    writeAuditLog({
      action: 'workflow.assignment.update',
      userId: session.userId,
      username: session.username,
      tenantId: session.tenantId,
      targetId: projectId,
      targetType: 'project-workflow',
      details: JSON.stringify({
        submissionPackageId: submission.id,
        assigneeId: submission.assigneeId,
      }),
    });
    return NextResponse.json({ submission });
  } catch (error) {
    return workflowApiError(error);
  }
});
