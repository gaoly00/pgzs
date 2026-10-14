import { NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import {
  listCompletedWorkflowReviewTasks,
  listWorkflowReviewTasks,
} from '@/lib/repositories/project-workflow-repo';

export const GET = withAuth(async (_request, session) => {
  return NextResponse.json({
    tasks: listWorkflowReviewTasks({
      tenantId: session.tenantId,
      userId: session.userId,
      role: session.role,
    }),
    completedTasks: listCompletedWorkflowReviewTasks({
      tenantId: session.tenantId,
      userId: session.userId,
      role: session.role,
    }),
});
});
