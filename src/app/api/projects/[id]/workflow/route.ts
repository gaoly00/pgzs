import { NextRequest, NextResponse } from 'next/server';
import { existsSync } from 'fs';

import { writeAuditLog } from '@/lib/audit-logger';
import { withAuth } from '@/lib/auth/with-auth';
import { findUserById } from '@/lib/auth/store';
import { hasBusinessRole } from '@/lib/organization-store';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { getProjectFileHashes } from '@/lib/project-document-files';
import { approvalStillValid } from '@/lib/project-workflow-domain';
import { listReportDrafts } from '@/lib/report-draft-composer';
import {
  assertProjectWorkflowAccess,
  getProjectSolutionBinding,
  isProjectWorkflowOwner,
  listProjectReviewReturnArtifacts,
  listProjectSubmissionPackages,
  listProjectWorkflowEvents,
  listReviewIssues,
} from '@/lib/repositories/project-workflow-repo';
import {
  getReviewWorkingCopyPath,
  hashReviewWorkingCopy,
  verifyImmutableReviewReturnArtifact,
} from '@/lib/review-artifact-store';
import { verifyImmutableSubmissionPackage } from '@/lib/submission-package-store';

export const GET = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
  try {
    assertProjectWorkflowAccess({
      tenantId: session.tenantId,
      projectId,
      userId: session.userId,
      role: session.role,
      access: 'read',
    });
    const binding = getProjectSolutionBinding(session.tenantId, projectId);
    const submissions = listProjectSubmissionPackages(session.tenantId, projectId);
    const currentHashes = (() => {
      try { return getProjectFileHashes(session.tenantId, projectId); } catch { return null; }
    })();
    const approved = submissions.find((item) => item.stage === 'final_review' && item.status === 'approved');
    const approvalValid = Boolean(
      binding
      && (binding.workflowState === 'approved' || binding.workflowState === 'issued')
      && approved
      && currentHashes
      && approvalStillValid({
        state: binding.workflowState,
        currentHashes,
        approvedHashes: { calculation: approved.calculationHash, report: approved.reportHash },
      }),
    );
    const issues = submissions.flatMap((submission) => listReviewIssues(session.tenantId, submission.id));
    const pending = submissions.find((submission) => submission.status === 'submitted');
    const userIdentityCache = new Map<string, { username: string; displayName: string } | null>();
    const getUserIdentity = (userId: string) => {
      if (!userIdentityCache.has(userId)) {
        const user = findUserById(userId);
        userIdentityCache.set(userId, user
          ? { username: user.username, displayName: user.displayName }
          : null);
      }
      return userIdentityCache.get(userId) ?? null;
    };
    const reviewWorking = pending && pending.stage !== 'issuance'
      ? (() => {
        try {
          const calculationPath = getReviewWorkingCopyPath(
            session.tenantId,
            projectId,
            pending.id,
            'excel',
          );
          const reportPath = getReviewWorkingCopyPath(
            session.tenantId,
            projectId,
            pending.id,
            'word',
          );
          const calculationHash = existsSync(calculationPath)
            ? hashReviewWorkingCopy({
              tenantId: session.tenantId,
              projectId,
              submissionId: pending.id,
              kind: 'excel',
            })
            : pending.calculationHash;
          const reportHash = existsSync(reportPath)
            ? hashReviewWorkingCopy({
              tenantId: session.tenantId,
              projectId,
              submissionId: pending.id,
              kind: 'word',
            })
            : pending.reportHash;
          return {
            submissionPackageId: pending.id,
            calculationHash,
            reportHash,
            calculationChanged: calculationHash !== pending.calculationHash,
            reportChanged: reportHash !== pending.reportHash,
          };
        } catch {
          return null;
        }
      })()
      : null;
    const submissionViews = submissions.map((submission) => {
      const actor = getUserIdentity(submission.actorId);
      const assignee = submission.assigneeId ? getUserIdentity(submission.assigneeId) : null;
      try {
        const metadata = submission.reviewMetadata && typeof submission.reviewMetadata === 'object'
          ? submission.reviewMetadata as Record<string, unknown>
          : {};
        return {
          ...submission,
          actorUsername: actor?.username ?? null,
          actorDisplayName: actor?.displayName ?? null,
          assigneeUsername: assignee?.username ?? null,
          assigneeDisplayName: assignee?.displayName ?? null,
          integrity: verifyImmutableSubmissionPackage(submission.packagePath, {
            manifestHash: typeof metadata.manifestHash === 'string' ? metadata.manifestHash : undefined,
            submissionId: submission.id,
            tenantId: submission.tenantId,
            projectId: submission.projectId,
            stage: submission.stage,
            calculationHash: submission.calculationHash,
            reportHash: submission.reportHash,
            methodProfileId: submission.methodProfileId,
            methodSelection: submission.methodSelection,
          }),
        };
      } catch (error) {
        return {
          ...submission,
          actorUsername: actor?.username ?? null,
          actorDisplayName: actor?.displayName ?? null,
          assigneeUsername: assignee?.username ?? null,
          assigneeDisplayName: assignee?.displayName ?? null,
          integrity: { ok: false, errors: [error instanceof Error ? error.message : '提交包校验失败'] },
        };
      }
    });
    const reviewReturns = listProjectReviewReturnArtifacts(session.tenantId, projectId)
      .map((artifact) => {
        const source = submissions.find((submission) => submission.id === artifact.sourceSubmissionPackageId);
        const reviewer = getUserIdentity(artifact.reviewerId);
        try {
          return {
            ...artifact,
            sourceSequence: source?.sequence ?? null,
            reviewerUsername: reviewer?.username ?? null,
            reviewerDisplayName: reviewer?.displayName ?? null,
            integrity: verifyImmutableReviewReturnArtifact(artifact.packagePath, {
              artifactId: artifact.id,
              sourceSubmissionPackageId: artifact.sourceSubmissionPackageId,
              tenantId: artifact.tenantId,
              projectId: artifact.projectId,
              stage: artifact.stage,
              reviewerId: artifact.reviewerId,
              baseCalculationHash: artifact.baseCalculationHash,
              baseReportHash: artifact.baseReportHash,
              reviewedCalculationHash: artifact.reviewedCalculationHash,
              reviewedReportHash: artifact.reviewedReportHash,
              manifestHash: artifact.manifestHash,
            }),
          };
        } catch (error) {
          return {
            ...artifact,
            sourceSequence: source?.sequence ?? null,
            reviewerUsername: reviewer?.username ?? null,
            reviewerDisplayName: reviewer?.displayName ?? null,
            integrity: { ok: false, errors: [error instanceof Error ? error.message : '退回版本校验失败'] },
          };
        }
      });
    writeAuditLog({
      action: 'workflow.read',
      userId: session.userId,
      username: session.username,
      tenantId: session.tenantId,
      targetId: projectId,
      targetType: 'project-workflow',
      details: JSON.stringify({ role: session.role }),
    });
    const isProjectOwner = isProjectWorkflowOwner(session.tenantId, projectId, session.userId);
    const canManageReportDrafts = isProjectOwner
      && hasBusinessRole(session.tenantId, session.userId, 'valuer');
    return NextResponse.json({
      binding,
      isProjectOwner,
      currentHashes,
      approvalValid,
      submissions: submissionViews,
      reviewWorking,
      reviewReturns,
      issues,
      events: listProjectWorkflowEvents(session.tenantId, projectId).map((event) => {
        const actor = getUserIdentity(event.actorId);
        return {
          ...event,
          actorUsername: actor?.username ?? null,
          actorDisplayName: actor?.displayName ?? null,
        };
      }),
      pendingDrafts: canManageReportDrafts
        ? listReportDrafts(session.tenantId, projectId)
        : [],
    });
  } catch (error) {
    return workflowApiError(error);
  }
});
