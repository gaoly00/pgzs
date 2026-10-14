import { NextRequest, NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import { hasBusinessRole } from '@/lib/organization-store';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import {
  assertProjectWorkflowAccess,
  assertSubmissionAssignedTo,
  listProjectSubmissionPackages,
  listWorkflowAssignees,
} from '@/lib/repositories/project-workflow-repo';

export const GET = withAuth(async (request: NextRequest, session) => {
  const projectId = request.nextUrl.searchParams.get('projectId');
  const stage = request.nextUrl.searchParams.get('stage');
  if (!projectId || (stage !== 'review' && stage !== 'final_review')) {
    return NextResponse.json({ error: '项目和审核阶段不能为空' }, { status: 400 });
  }
  try {
    if (stage === 'final_review' && hasBusinessRole(session.tenantId, session.userId, 'reviewer')) {
      assertProjectWorkflowAccess({
        tenantId: session.tenantId,
        projectId,
        userId: session.userId,
        role: session.role,
        access: 'read',
      });
      const reviewSubmission = listProjectSubmissionPackages(session.tenantId, projectId)
        .find((submission) => submission.stage === 'review'
          && (submission.status === 'submitted' || submission.status === 'approved'));
      if (!reviewSubmission) {
        return NextResponse.json({ error: '当前没有可移交终审的复审版本' }, { status: 409 });
      }
      assertSubmissionAssignedTo(reviewSubmission, session.userId);
    } else {
      assertProjectWorkflowAccess({
        tenantId: session.tenantId,
        projectId,
        userId: session.userId,
        role: session.role,
        access: 'operate',
      });
    }
    return NextResponse.json({
      assignees: listWorkflowAssignees(session.tenantId, stage, projectId)
        .filter((assignee) => assignee.id !== session.userId),
    });
  } catch (error) {
    return workflowApiError(error);
  }
});
