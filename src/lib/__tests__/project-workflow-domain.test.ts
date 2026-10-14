import { describe, expect, it } from 'vitest';

import {
  approvalStillValid,
  canMutateReportDraft,
  decideWorkflowTransition,
  InvalidWorkflowTransitionError,
} from '@/lib/project-workflow-domain';

describe('project review workflow', () => {
  it('supports review return/resubmit and final review approval', () => {
    expect(decideWorkflowTransition({ state: 'working' }, 'submit_review')).toEqual({
      nextState: 'review_pending',
      submissionStage: 'review',
    });
    expect(decideWorkflowTransition({ state: 'review_pending', reviewStage: 'review' }, 'return').nextState).toBe('review_returned');
    expect(decideWorkflowTransition({ state: 'review_returned' }, 'submit_review').nextState).toBe('review_pending');
    expect(() => decideWorkflowTransition({ state: 'invalidated' }, 'submit_review'))
      .toThrow(InvalidWorkflowTransitionError);
    expect(decideWorkflowTransition({ state: 'review_pending', reviewStage: 'review' }, 'approve')).toEqual({
      nextState: 'final_pending',
      submissionStage: 'final_review',
    });
    expect(decideWorkflowTransition({ state: 'final_pending', reviewStage: 'final_review' }, 'approve').nextState).toBe('approved');
  });

  it('requires an approved review version before final review', () => {
    expect(() => decideWorkflowTransition({ state: 'working', hasApprovedReview: false }, 'submit_final'))
      .toThrow(InvalidWorkflowTransitionError);
    expect(decideWorkflowTransition({ state: 'working', hasApprovedReview: true }, 'submit_final').nextState).toBe('final_pending');
    expect(() => decideWorkflowTransition({ state: 'final_returned', hasApprovedReview: false }, 'submit_final'))
      .toThrow(InvalidWorkflowTransitionError);
    expect(decideWorkflowTransition({ state: 'final_returned', hasApprovedReview: true }, 'submit_final').nextState)
      .toBe('final_pending');
  });

  it('invalidates approval when either current file hash changes', () => {
    expect(approvalStillValid({
      state: 'approved',
      currentHashes: { calculation: 'a', report: 'b' },
      approvedHashes: { calculation: 'a', report: 'b' },
    })).toBe(true);
    expect(() => decideWorkflowTransition({
      state: 'approved',
      currentHashes: { calculation: 'changed', report: 'b' },
      approvedHashes: { calculation: 'a', report: 'b' },
    }, 'issue')).toThrow('原审批已失效');
  });

  it('allows report draft generation only while the project is editable', () => {
    expect(canMutateReportDraft('working')).toBe(true);
    expect(canMutateReportDraft('review_returned')).toBe(true);
    expect(canMutateReportDraft('final_returned')).toBe(true);
    expect(canMutateReportDraft('invalidated')).toBe(false);
    expect(canMutateReportDraft('review_pending')).toBe(false);
    expect(canMutateReportDraft('approved')).toBe(false);
  });
});
