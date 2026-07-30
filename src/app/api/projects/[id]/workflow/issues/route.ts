import { NextRequest, NextResponse } from 'next/server';

import { writeAuditLog } from '@/lib/audit-logger';
import { withAuth } from '@/lib/auth/with-auth';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import {
  assertProjectWorkflowAccess,
  assertSubmissionAssignedTo,
  createReviewIssue,
  getProjectSolutionBinding,
  getSubmissionPackage,
} from '@/lib/repositories/project-workflow-repo';

export const POST = withAuth(async (
  request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
  const body = (await request.json().catch(() => ({}))) as {
    submissionPackageId?: unknown;
    targetType?: unknown;
    targetRef?: unknown;
    message?: unknown;
  };
  if (typeof body.submissionPackageId !== 'string' || typeof body.message !== 'string') {
    return NextResponse.json({ error: '提交包和审核意见不能为空' }, { status: 400 });
  }
  const submission = getSubmissionPackage(session.tenantId, body.submissionPackageId);
  if (!submission || submission.projectId !== projectId) {
    return NextResponse.json({ error: '提交包不存在' }, { status: 404 });
  }
  const binding = getProjectSolutionBinding(session.tenantId, projectId);
  const expectedState = submission.stage === 'review' ? 'review_pending' : 'final_pending';
  if (submission.status !== 'submitted' || !binding || binding.workflowState !== expectedState) {
    return NextResponse.json({ error: '只能对当前待审核的提交包添加审核意见' }, { status: 409 });
  }
  const targetType = body.targetType === 'report' || body.targetType === 'calculation'
    ? body.targetType
    : 'general';
  try {
    assertProjectWorkflowAccess({
      tenantId: session.tenantId,
      projectId,
      userId: session.userId,
      role: session.role,
      access: submission.stage === 'final_review' ? 'final_review' : 'review',
    });
    assertSubmissionAssignedTo(submission, session.userId);
    const issue = createReviewIssue({
      tenantId: session.tenantId,
      projectId,
      submissionPackageId: submission.id,
      stage: submission.stage,
      targetType,
      targetRef: typeof body.targetRef === 'string' ? body.targetRef : null,
      message: body.message,
      createdBy: session.userId,
    });
    writeAuditLog({
      action: 'workflow.issue.create',
      userId: session.userId,
      username: session.username,
      tenantId: session.tenantId,
      targetId: projectId,
      targetType: 'project-workflow',
      details: JSON.stringify({ issueId: issue.id, submissionPackageId: submission.id }),
    });
    return NextResponse.json({ issue }, { status: 201 });
  } catch (error) {
    return workflowApiError(error);
  }
});
