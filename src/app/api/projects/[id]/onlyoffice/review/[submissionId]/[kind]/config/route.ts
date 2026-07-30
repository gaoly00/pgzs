import { NextRequest, NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import {
  getOnlyOfficeReviewEditorAccess,
  getOnlyOfficeReviewTokenScope,
  parseReviewDocumentKind,
  resolveOnlyOfficeReviewAccess,
} from '@/lib/onlyoffice-review-access';
import { resolveOnlyOfficeAppBaseUrl } from '@/lib/onlyoffice-public-url';
import { createOnlyOfficeToken } from '@/lib/onlyoffice-token';
import {
  buildReviewDocumentKey,
  ensureReviewWorkingCopy,
} from '@/lib/review-artifact-store';
import { verifyImmutableSubmissionPackage } from '@/lib/submission-package-store';

function getAppBaseUrl(request: NextRequest): string {
  const configuredUrl = process.env.ONLYOFFICE_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  return resolveOnlyOfficeAppBaseUrl(request.nextUrl.origin, configuredUrl);
}

function getDocumentServerUrl(): string {
  return (process.env.NEXT_PUBLIC_ONLYOFFICE_DOCS_URL || 'http://localhost:8080').replace(/\/$/, '');
}

export const GET = withAuth(async (
  request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string; submissionId: string; kind: string }> },
) => {
  const { id: projectId, submissionId, kind: rawKind } = await params;
  const kind = parseReviewDocumentKind(rawKind);
  if (!kind) return NextResponse.json({ error: '不支持的审核文件类型' }, { status: 404 });

  const accessPolicy = resolveOnlyOfficeReviewAccess({
    tenantId: session.tenantId,
    projectId,
    submissionId,
    actorId: session.userId,
    kind,
  });
  if (!accessPolicy) return NextResponse.json({ error: '审核任务不存在或已失效' }, { status: 404 });

  const metadata = accessPolicy.submission.reviewMetadata && typeof accessPolicy.submission.reviewMetadata === 'object'
    ? accessPolicy.submission.reviewMetadata as Record<string, unknown>
    : {};
  const integrity = verifyImmutableSubmissionPackage(accessPolicy.submission.packagePath, {
    manifestHash: typeof metadata.manifestHash === 'string' ? metadata.manifestHash : undefined,
    submissionId: accessPolicy.submission.id,
    tenantId: accessPolicy.submission.tenantId,
    projectId: accessPolicy.submission.projectId,
    stage: accessPolicy.submission.stage,
    calculationHash: accessPolicy.submission.calculationHash,
    reportHash: accessPolicy.submission.reportHash,
    methodProfileId: accessPolicy.submission.methodProfileId,
    methodSelection: accessPolicy.submission.methodSelection,
  });
  if (!integrity.ok) {
    return NextResponse.json({ error: '原始提交版本完整性校验失败' }, { status: 409 });
  }

  ensureReviewWorkingCopy({
    tenantId: session.tenantId,
    projectId,
    submissionId,
    sourcePackagePath: accessPolicy.submission.packagePath,
    kind,
  });

  const tokenScope = getOnlyOfficeReviewTokenScope({
    tenantId: session.tenantId,
    actorId: session.userId,
    submissionId,
    kind,
  });
  const access = createOnlyOfficeToken(projectId, tokenScope);
  const appBaseUrl = getAppBaseUrl(request);
  const tenant = encodeURIComponent(session.tenantId);
  const actor = encodeURIComponent(session.userId);
  const routeBase = `/api/projects/${encodeURIComponent(projectId)}/onlyoffice/review/${encodeURIComponent(submissionId)}/${kind}`;
  const query = `tenant=${tenant}&actor=${actor}&access=${access}`;
  const editorAccess = getOnlyOfficeReviewEditorAccess(kind);
  const fileType = kind === 'word' ? 'docx' : 'xlsx';

  return NextResponse.json({
    documentServerUrl: getDocumentServerUrl(),
    config: {
      document: {
        fileType,
        key: buildReviewDocumentKey({
          tenantId: session.tenantId,
          projectId,
          submissionId,
          kind,
        }),
        title: `review-${accessPolicy.submission.sequence}.${fileType}`,
        url: `${appBaseUrl}${routeBase}/file?${query}`,
        permissions: {
          ...editorAccess.permissions,
          download: true,
          print: true,
        },
      },
      documentType: kind === 'word' ? 'word' : 'cell',
      editorConfig: {
        callbackUrl: `${appBaseUrl}${routeBase}/callback?${query}`,
        lang: 'zh-CN',
        mode: editorAccess.mode,
        user: {
          id: session.userId,
          name: session.username,
        },
        customization: {
          autosave: true,
          forcesave: true,
          compactHeader: true,
          compactToolbar: false,
          toolbarHideFileName: true,
          ...(kind === 'word'
            ? { review: { trackChanges: true, reviewDisplay: 'markup' } }
            : {}),
          logo: { visible: false },
        },
      },
      height: '100%',
      type: 'desktop',
      width: '100%',
    },
  });
});
