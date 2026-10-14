import { NextRequest, NextResponse } from 'next/server';

import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { writeAuditLog } from '@/lib/audit-logger';
import { withAuth } from '@/lib/auth/with-auth';
import { getProjectForReadAccess } from '@/lib/repositories/project-repo';
import {
  assertProjectWorkflowAccess,
  getSubmissionPackage,
} from '@/lib/repositories/project-workflow-repo';
import {
  readImmutableSubmissionDocuments,
  verifyImmutableSubmissionPackage,
} from '@/lib/submission-package-store';
import {
  createIssuanceDocumentsZip,
  createSubmissionDocumentsZip,
  issuanceDownloadFileName,
  submissionDownloadFileName,
} from '@/lib/submission-download';

const STAGE_LABEL = {
  review: '复审',
  final_review: '终审',
  issuance: '正式出具',
} as const;

export const GET = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string; submissionId: string }> },
) => {
  const { id: projectId, submissionId } = await params;
  try {
    assertProjectWorkflowAccess({
      tenantId: session.tenantId,
      projectId,
      userId: session.userId,
      role: session.role,
      access: 'read',
    });
    const submission = getSubmissionPackage(session.tenantId, submissionId);
    if (!submission || submission.projectId !== projectId) {
      return NextResponse.json({ error: '提交版本不存在' }, { status: 404 });
    }

    const metadata = submission.reviewMetadata && typeof submission.reviewMetadata === 'object'
      ? submission.reviewMetadata as Record<string, unknown>
      : {};
    const integrity = verifyImmutableSubmissionPackage(submission.packagePath, {
      manifestHash: typeof metadata.manifestHash === 'string' ? metadata.manifestHash : undefined,
      submissionId: submission.id,
      tenantId: submission.tenantId,
      projectId: submission.projectId,
      stage: submission.stage,
      calculationHash: submission.calculationHash,
      reportHash: submission.reportHash,
      methodProfileId: submission.methodProfileId,
      methodSelection: submission.methodSelection,
    });
    if (!integrity.ok) {
      return NextResponse.json(
        { error: '提交版本文件校验失败，不能下载' },
        { status: 409 },
      );
    }

    const project = getProjectForReadAccess(
      session.tenantId,
      projectId,
      session.userId,
      session.role,
    );
    if (!project) return NextResponse.json({ error: '项目不存在' }, { status: 404 });

    const documents = readImmutableSubmissionDocuments(submission.packagePath);
    if (submission.stage === 'issuance' && !documents.pdfBytes) {
      return NextResponse.json(
        { error: '该历史出具版本未保存原始 PDF，无法保证重新生成文件与正式出具原件一致' },
        { status: 409 },
      );
    }
    const zipBytes = submission.stage === 'issuance'
      ? createIssuanceDocumentsZip({
          calculationBytes: documents.calculationBytes,
          reportBytes: documents.reportBytes,
          pdfBytes: documents.pdfBytes!,
          projectName: project.name,
          sequence: submission.sequence,
        })
      : createSubmissionDocumentsZip({
          calculationBytes: documents.calculationBytes,
          reportBytes: documents.reportBytes,
          projectName: project.name,
          sequence: submission.sequence,
          stageLabel: STAGE_LABEL[submission.stage],
          versionLabel: '提交',
        });
    const fileName = submission.stage === 'issuance'
      ? issuanceDownloadFileName({ projectName: project.name, sequence: submission.sequence })
      : submissionDownloadFileName({
          projectName: project.name,
          sequence: submission.sequence,
          stageLabel: STAGE_LABEL[submission.stage],
        });
    writeAuditLog({
      action: 'workflow.submission.download',
      userId: session.userId,
      username: session.username,
      tenantId: session.tenantId,
      targetId: submission.id,
      targetType: 'submission-package',
      details: JSON.stringify({ projectId, sequence: submission.sequence, stage: submission.stage }),
    });
    return new Response(new Uint8Array(zipBytes), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return workflowApiError(error);
  }
});
