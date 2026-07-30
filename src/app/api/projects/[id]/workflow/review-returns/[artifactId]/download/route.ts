import { NextRequest, NextResponse } from 'next/server';

import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { writeAuditLog } from '@/lib/audit-logger';
import { withAuth } from '@/lib/auth/with-auth';
import { getProjectForReadAccess } from '@/lib/repositories/project-repo';
import {
  assertProjectWorkflowAccess,
  getReviewReturnArtifact,
  getSubmissionPackage,
} from '@/lib/repositories/project-workflow-repo';
import {
  readImmutableReviewReturnDocuments,
  verifyImmutableReviewReturnArtifact,
} from '@/lib/review-artifact-store';
import { createSubmissionDocumentsZip } from '@/lib/submission-download';

function downloadFileName(projectName: string, sequence: number, stage: 'review' | 'final_review'): string {
  const safeProjectName = projectName
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .trim()
    .slice(0, 80) || '项目';
  return `${safeProjectName}-第${sequence}版-${stage === 'review' ? '复审' : '终审'}退回文件.zip`;
}

export const GET = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string; artifactId: string }> },
) => {
  const { id: projectId, artifactId } = await params;
  try {
    assertProjectWorkflowAccess({
      tenantId: session.tenantId,
      projectId,
      userId: session.userId,
      role: session.role,
      access: 'read',
    });
    const artifact = getReviewReturnArtifact(session.tenantId, artifactId);
    if (!artifact || artifact.projectId !== projectId) {
      return NextResponse.json({ error: '审核退回版本不存在' }, { status: 404 });
    }
    const source = getSubmissionPackage(session.tenantId, artifact.sourceSubmissionPackageId);
    if (!source || source.projectId !== projectId) {
      return NextResponse.json({ error: '原始提交版本不存在' }, { status: 409 });
    }
    const integrity = verifyImmutableReviewReturnArtifact(artifact.packagePath, {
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
    });
    if (!integrity.ok) {
      return NextResponse.json({ error: '审核退回版本文件校验失败，不能下载' }, { status: 409 });
    }
    const project = getProjectForReadAccess(
      session.tenantId,
      projectId,
      session.userId,
      session.role,
    );
    if (!project) return NextResponse.json({ error: '项目不存在' }, { status: 404 });

    const zipBytes = createSubmissionDocumentsZip({
      ...readImmutableReviewReturnDocuments(artifact.packagePath),
      projectName: project.name,
      sequence: source.sequence,
      stageLabel: artifact.stage === 'review' ? '复审' : '终审',
      versionLabel: '退回',
    });
    writeAuditLog({
      action: 'workflow.review-return.download',
      userId: session.userId,
      username: session.username,
      tenantId: session.tenantId,
      targetId: artifact.id,
      targetType: 'review-return-artifact',
      details: JSON.stringify({
        projectId,
        sourceSubmissionPackageId: source.id,
        sourceSequence: source.sequence,
        stage: artifact.stage,
      }),
    });
    return new Response(new Uint8Array(zipBytes), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(
          downloadFileName(project.name, source.sequence, artifact.stage),
        )}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return workflowApiError(error);
  }
});
