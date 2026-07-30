import { NextRequest, NextResponse } from 'next/server';

import { verifyOnlyOfficeToken } from '@/lib/onlyoffice-token';
import { getSubmissionPackage } from '@/lib/repositories/project-workflow-repo';
import {
  readImmutableSubmissionDocuments,
  verifyImmutableSubmissionPackage,
} from '@/lib/submission-package-store';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; submissionId: string }> },
) {
  const { id: projectId, submissionId } = await params;
  const tenantId = request.nextUrl.searchParams.get('tenant');
  const access = request.nextUrl.searchParams.get('access');
  if (!tenantId || !verifyOnlyOfficeToken(
    projectId,
    access,
    `issuance-pdf:${tenantId}:${submissionId}`,
  )) {
    return NextResponse.json({ error: '文件不存在' }, { status: 404 });
  }

  const submission = getSubmissionPackage(tenantId, submissionId);
  if (
    !submission
    || submission.projectId !== projectId
    || submission.stage !== 'final_review'
    || submission.status !== 'approved'
  ) {
    return NextResponse.json({ error: '终审通过版本不存在' }, { status: 404 });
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
    return NextResponse.json({ error: '终审通过版本校验失败' }, { status: 409 });
  }

  return new Response(new Uint8Array(readImmutableSubmissionDocuments(submission.packagePath).reportBytes), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Cache-Control': 'no-store',
    },
  });
}
