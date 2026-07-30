import { NextRequest, NextResponse } from 'next/server';

import { writeAuditLog } from '@/lib/audit-logger';
import { withAuth } from '@/lib/auth/with-auth';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import {
  assertProjectWorkflowAccess,
  getProjectSolutionBinding,
  getReviewIssue,
  getSubmissionPackage,
  resolveReviewIssue,
} from '@/lib/repositories/project-workflow-repo';

export const PATCH = withAuth(async (
  request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string; issueId: string }> },
) => {
  const { id: projectId, issueId } = await params;
  const body = (await request.json().catch(() => ({}))) as { status?: unknown };
  if (body.status !== 'resolved') {
    return NextResponse.json({ error: '只支持将审核意见标记为已解决' }, { status: 400 });
  }
  const existing = getReviewIssue(session.tenantId, issueId);
  if (!existing || existing.projectId !== projectId) {
    return NextResponse.json({ error: '审核意见不存在' }, { status: 404 });
  }
  const submission = getSubmissionPackage(session.tenantId, existing.submissionPackageId);
  const binding = getProjectSolutionBinding(session.tenantId, projectId);
  const expectedState = submission?.stage === 'review' ? 'review_returned' : 'final_returned';
  if (!submission || submission.status !== 'returned' || !binding || binding.workflowState !== expectedState) {
    return NextResponse.json({ error: '只能处理当前退回轮次的审核意见' }, { status: 409 });
  }
  try {
    assertProjectWorkflowAccess({
      tenantId: session.tenantId,
      projectId,
      userId: session.userId,
      role: session.role,
      access: 'operate',
    });
    const issue = resolveReviewIssue(session.tenantId, issueId, session.userId);
    writeAuditLog({
      action: 'workflow.issue.resolve',
      userId: session.userId,
      username: session.username,
      tenantId: session.tenantId,
      targetId: projectId,
      targetType: 'project-workflow',
      details: JSON.stringify({ issueId }),
    });
    return NextResponse.json({ issue });
  } catch (error) {
    return workflowApiError(error);
  }
});
