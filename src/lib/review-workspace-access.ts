import type {
  ProjectWorkflowState,
  SubmissionPackage,
} from '@/types/institution-workflow';

type ReviewWorkspaceRole = 'admin' | 'manager' | 'reviewer' | 'valuer';

export function findAssignedReviewSubmission(input: {
  workflowState: ProjectWorkflowState | null | undefined;
  submissions: SubmissionPackage[];
  userId: string | null | undefined;
  role: ReviewWorkspaceRole | null | undefined;
}): SubmissionPackage | null {
  const expected = input.workflowState === 'review_pending'
    ? { stage: 'review' as const, role: 'reviewer' as const }
    : input.workflowState === 'final_pending'
      ? { stage: 'final_review' as const, role: 'manager' as const }
      : null;
  if (!expected || input.role !== expected.role || !input.userId) return null;

  return input.submissions.find((submission) => (
    submission.status === 'submitted'
    && submission.stage === expected.stage
    && submission.assigneeId === input.userId
  )) ?? null;
}
