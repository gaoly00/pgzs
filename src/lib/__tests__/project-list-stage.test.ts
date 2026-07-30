import { describe, expect, it } from 'vitest';

import {
  PROJECT_LIST_STAGE_CONFIG,
  resolveProjectListStage,
} from '@/lib/project-list-stage';

describe('project list workflow stage', () => {
  it('uses the review workflow instead of the legacy draft phase', () => {
    expect(resolveProjectListStage({
      workflowState: 'review_pending',
      status: { phase: 'draft' },
    })).toBe('review_pending');
    expect(PROJECT_LIST_STAGE_CONFIG.review_pending.label).toBe('待复审');

    expect(resolveProjectListStage({
      workflowState: 'final_pending',
      status: { phase: 'draft' },
    })).toBe('final_pending');
    expect(PROJECT_LIST_STAGE_CONFIG.final_pending.label).toBe('待终审');
  });

  it('shows review-approved work separately from an initial draft', () => {
    expect(resolveProjectListStage({
      workflowState: 'working',
      hasApprovedReview: false,
    })).toBe('draft');
    expect(resolveProjectListStage({
      workflowState: 'working',
      hasApprovedReview: true,
    })).toBe('review_approved');
    expect(PROJECT_LIST_STAGE_CONFIG.review_approved.label).toBe('复审通过');
  });

  it('keeps legacy phases when a project has no workflow binding', () => {
    expect(resolveProjectListStage({ status: { phase: 'data-entry' } })).toBe('data-entry');
    expect(resolveProjectListStage({ status: { phase: 'archived' } })).toBe('archived');
  });
});
