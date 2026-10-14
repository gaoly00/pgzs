import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { getOnlyOfficeEditorAccess, resolveOnlyOfficeProjectAccess } from '@/lib/onlyoffice-access';
import {
  getOnlyOfficeDocumentKey,
  hasOnlyOfficeMainReport,
} from '@/lib/onlyoffice-document-store';
import { resolveOnlyOfficeAppBaseUrl } from '@/lib/onlyoffice-public-url';
import { createOnlyOfficeToken } from '@/lib/onlyoffice-token';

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
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
  const accessPolicy = resolveOnlyOfficeProjectAccess(session.tenantId, projectId, session.userId);

  if (!accessPolicy) {
    return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  }

  if (!hasOnlyOfficeMainReport(session.tenantId, projectId)) {
    return NextResponse.json(
      { error: '项目尚未初始化报告文件，请先绑定并初始化已发布的机构方案。' },
      { status: 409 },
    );
  }

  const appBaseUrl = getAppBaseUrl(request);
  const documentServerUrl = getDocumentServerUrl();
  const title = `${accessPolicy.project.name || '估价报告'}.docx`;
  const editorAccess = getOnlyOfficeEditorAccess(
    accessPolicy.canEditReport,
    accessPolicy.canReviewReport,
  );
  const tenant = encodeURIComponent(session.tenantId);
  const access = createOnlyOfficeToken(projectId, `report:${session.tenantId}:${session.userId}`);
  const actor = encodeURIComponent(session.userId);

  return NextResponse.json({
    documentServerUrl,
    config: {
      document: {
        fileType: 'docx',
        key: getOnlyOfficeDocumentKey(session.tenantId, projectId),
        title,
        url: `${appBaseUrl}/api/projects/${projectId}/onlyoffice/file?tenant=${tenant}&actor=${actor}&access=${access}`,
        permissions: {
          ...editorAccess.permissions,
          download: true,
          print: true,
        },
      },
      documentType: 'word',
      editorConfig: {
        callbackUrl: `${appBaseUrl}/api/projects/${projectId}/onlyoffice/callback?tenant=${tenant}&actor=${actor}&access=${access}`,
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
          ...(accessPolicy.canReviewReport
            ? { review: { trackChanges: false, reviewDisplay: 'markup' } }
            : {}),
          logo: {
            visible: false,
          },
        },
      },
      height: '100%',
      type: 'desktop',
      width: '100%',
    },
  });
});
