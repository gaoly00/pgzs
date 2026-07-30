import { describe, expect, it } from 'vitest';

import { findAssignedReviewSubmission } from '@/lib/review-workspace-access';
import type { SubmissionPackage } from '@/types/institution-workflow';

function submission(overrides: Partial<SubmissionPackage> = {}): SubmissionPackage {
  return {
    id: 'submission-1',
    tenantId: 'tenant-1',
    projectId: 'project-1',
    sequence: 1,
    stage: 'review',
    status: 'submitted',
    actorId: 'valuer-1',
    actorRole: 'valuer',
    assigneeId: 'reviewer-1',
    assignedBy: 'valuer-1',
    assignedAt: '2026-07-28T00:00:00.000Z',
    solutionVersionId: 'solution-1',
    contentVersionIds: [],
    methodProfileId: null,
    methodSelection: [],
    methodReason: null,
    calculationHash: 'calculation-hash',
    reportHash: 'report-hash',
    baseCalculationHash: null,
    baseReportHash: null,
    packagePath: 'submission-package',
    extraction: {},
    preflight: {},
    reviewMetadata: {},
    createdAt: '2026-07-28T00:00:00.000Z',
    updatedAt: '2026-07-28T00:00:00.000Z',
    ...overrides,
  };
}

describe('review workspace access', () => {
  it('routes the assigned reviewer to the pending review copy', () => {
    const pending = submission();

    expect(findAssignedReviewSubmission({
      workflowState: 'review_pending',
      submissions: [pending],
      userId: 'reviewer-1',
      role: 'reviewer',
    })).toBe(pending);
  });

  it('routes the assigned manager to the pending final-review copy', () => {
    const pending = submission({
      stage: 'final_review',
      assigneeId: 'manager-1',
    });

    expect(findAssignedReviewSubmission({
      workflowState: 'final_pending',
      submissions: [pending],
      userId: 'manager-1',
      role: 'manager',
    })).toBe(pending);
  });

  it('keeps unrelated users and completed workflow states on the project files', () => {
    const pending = submission();

    expect(findAssignedReviewSubmission({
      workflowState: 'review_pending',
      submissions: [pending],
      userId: 'reviewer-2',
      role: 'reviewer',
    })).toBeNull();
    expect(findAssignedReviewSubmission({
      workflowState: 'review_returned',
      submissions: [pending],
      userId: 'reviewer-1',
      role: 'reviewer',
    })).toBeNull();
  });
});
