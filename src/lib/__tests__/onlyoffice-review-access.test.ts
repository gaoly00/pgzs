import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/auth/store', () => ({ findUserById: vi.fn() }));
vi.mock('@/lib/repositories/project-workflow-repo', () => ({ getSubmissionPackage: vi.fn() }));

import { findUserById } from '@/lib/auth/store';
import {
  getOnlyOfficeReviewEditorAccess,
  getOnlyOfficeReviewTokenScope,
  parseReviewDocumentKind,
  resolveOnlyOfficeReviewAccess,
} from '@/lib/onlyoffice-review-access';
import { getSubmissionPackage } from '@/lib/repositories/project-workflow-repo';
import type { SubmissionPackage } from '@/types/institution-workflow';

const submission = {
  id: 'submission-1',
  tenantId: 'tenant-1',
  projectId: 'project-1',
  stage: 'review',
  status: 'submitted',
  assigneeId: 'reviewer-1',
} as SubmissionPackage;

describe('ONLYOFFICE review copy access', () => {
  beforeEach(() => {
    vi.mocked(findUserById).mockReturnValue({
      id: 'reviewer-1',
      tenantId: 'tenant-1',
      role: 'reviewer',
    } as ReturnType<typeof findUserById>);
    vi.mocked(getSubmissionPackage).mockReturnValue(submission);
  });

  it('exposes full review tools for Word and normal editing for Excel', () => {
    expect(getOnlyOfficeReviewEditorAccess('word')).toEqual({
      permissions: { edit: true, review: true, comment: true },
      mode: 'edit',
    });
    expect(getOnlyOfficeReviewEditorAccess('excel')).toEqual({
      permissions: { edit: true, review: false, comment: true },
      mode: 'edit',
    });
  });

  it('accepts only supported review document kinds', () => {
    expect(parseReviewDocumentKind('word')).toBe('word');
    expect(parseReviewDocumentKind('excel')).toBe('excel');
    expect(parseReviewDocumentKind('report')).toBeNull();
  });

  it('grants access only to the assigned actor on a pending review submission', () => {
    expect(resolveOnlyOfficeReviewAccess({
      tenantId: 'tenant-1',
      projectId: 'project-1',
      submissionId: 'submission-1',
      actorId: 'reviewer-1',
      kind: 'word',
    })?.submission).toBe(submission);

    expect(resolveOnlyOfficeReviewAccess({
      tenantId: 'tenant-1',
      projectId: 'project-1',
      submissionId: 'submission-1',
      actorId: 'reviewer-2',
      kind: 'word',
    })).toBeNull();
  });

  it('rejects completed tasks and role/stage mismatches', () => {
    vi.mocked(getSubmissionPackage).mockReturnValue({ ...submission, status: 'returned' });
    expect(resolveOnlyOfficeReviewAccess({
      tenantId: 'tenant-1',
      projectId: 'project-1',
      submissionId: 'submission-1',
      actorId: 'reviewer-1',
      kind: 'excel',
    })).toBeNull();

    vi.mocked(getSubmissionPackage).mockReturnValue({ ...submission, stage: 'final_review' });
    expect(resolveOnlyOfficeReviewAccess({
      tenantId: 'tenant-1',
      projectId: 'project-1',
      submissionId: 'submission-1',
      actorId: 'reviewer-1',
      kind: 'excel',
    })).toBeNull();
  });

  it('grants final-review access to the assigned manager', () => {
    vi.mocked(findUserById).mockReturnValue({
      id: 'manager-1',
      tenantId: 'tenant-1',
      role: 'manager',
    } as ReturnType<typeof findUserById>);
    vi.mocked(getSubmissionPackage).mockReturnValue({
      ...submission,
      stage: 'final_review',
      assigneeId: 'manager-1',
    });

    expect(resolveOnlyOfficeReviewAccess({
      tenantId: 'tenant-1',
      projectId: 'project-1',
      submissionId: 'submission-1',
      actorId: 'manager-1',
      kind: 'word',
    })?.submission.stage).toBe('final_review');
  });

  it('binds token scope to tenant, actor, submission, and kind', () => {
    expect(getOnlyOfficeReviewTokenScope({
      tenantId: 'tenant-1',
      actorId: 'reviewer-1',
      submissionId: 'submission-1',
      kind: 'word',
    })).toBe('review:tenant-1:reviewer-1:submission-1:word');
  });
});
