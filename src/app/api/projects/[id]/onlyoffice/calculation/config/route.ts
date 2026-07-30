import { NextRequest, NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import {
  getCalculationDocumentKey,
  hasCalculationWorkbook,
} from '@/lib/onlyoffice-calculation-store';
import { createOnlyOfficeToken } from '@/lib/onlyoffice-token';
import { getOnlyOfficeEditorAccess, resolveOnlyOfficeProjectAccess } from '@/lib/onlyoffice-access';
import { getProjectSolutionBinding } from '@/lib/repositories/project-workflow-repo';
import { resolveOnlyOfficeAppBaseUrl } from '@/lib/onlyoffice-public-url';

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

  const binding = getProjectSolutionBinding(session.tenantId, projectId);
  if (!binding || !hasCalculationWorkbook(session.tenantId, projectId)) {
    return NextResponse.json(
      { error: '项目尚未初始化测算文件，请先绑定并初始化已发布的机构方案。' },
      { status: 409 },
    );
  }

  const tenant = encodeURIComponent(session.tenantId);
  const scope = `calculation:${session.tenantId}:${session.userId}`;
  const access = createOnlyOfficeToken(projectId, scope);
  const appBaseUrl = getAppBaseUrl(request);
  const editorAccess = getOnlyOfficeEditorAccess(accessPolicy.canEditCalculation);
  const actor = encodeURIComponent(session.userId);

  return NextResponse.json({
    documentServerUrl: getDocumentServerUrl(),
    config: {
      document: {
        fileType: 'xlsx',
        key: getCalculationDocumentKey(session.tenantId, projectId),
        title: `${accessPolicy.project.name || '项目测算'}.xlsx`,
        url: `${appBaseUrl}/api/projects/${projectId}/onlyoffice/calculation/file?tenant=${tenant}&actor=${actor}&access=${access}`,
        permissions: {
          ...editorAccess.permissions,
          download: true,
          print: true,
        },
      },
      documentType: 'cell',
      editorConfig: {
        callbackUrl: `${appBaseUrl}/api/projects/${projectId}/onlyoffice/calculation/callback?tenant=${tenant}&actor=${actor}&access=${access}`,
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
