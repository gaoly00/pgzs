import { findUserById } from '@/lib/auth/store';
import { getSubmissionPackage } from '@/lib/repositories/project-workflow-repo';
import type { SubmissionPackage } from '@/types/institution-workflow';
import type { ReviewDocumentKind } from '@/lib/review-artifact-store';
import { hasBusinessRole } from '@/lib/organization-store';

export interface OnlyOfficeReviewAccess {
  submission: SubmissionPackage;
  kind: ReviewDocumentKind;
}

export function parseReviewDocumentKind(value: string): ReviewDocumentKind | null {
  return value === 'word' || value === 'excel' ? value : null;
}

export function getOnlyOfficeReviewTokenScope(input: {
  tenantId: string;
  actorId: string;
  submissionId: string;
  kind: ReviewDocumentKind;
}): string {
  return `review:${input.tenantId}:${input.actorId}:${input.submissionId}:${input.kind}`;
}

export function getOnlyOfficeReviewEditorAccess(kind: ReviewDocumentKind) {
  return {
    permissions: {
      edit: true,
      review: kind === 'word',
      comment: true,
    },
    mode: 'edit' as const,
  };
}

export function resolveOnlyOfficeReviewAccess(input: {
  tenantId: string;
  projectId: string;
  submissionId: string;
  actorId: string;
  kind: ReviewDocumentKind;
}): OnlyOfficeReviewAccess | null {
  const actor = findUserById(input.actorId);
  if (!actor || actor.tenantId !== input.tenantId) return null;

  const submission = getSubmissionPackage(input.tenantId, input.submissionId);
  if (!submission
    || submission.projectId !== input.projectId
    || submission.status !== 'submitted'
    || submission.assigneeId !== input.actorId
    || (submission.stage !== 'review' && submission.stage !== 'final_review')) {
    return null;
  }

  const expectedRole = submission.stage === 'review' ? 'reviewer' : 'final_reviewer';
  const legacyRoleMatches = (expectedRole === 'reviewer' && actor.role === 'reviewer')
    || (expectedRole === 'final_reviewer' && actor.role === 'manager');
  if (!legacyRoleMatches && !hasBusinessRole(input.tenantId, input.actorId, expectedRole)) return null;

  return { submission, kind: input.kind };
}
