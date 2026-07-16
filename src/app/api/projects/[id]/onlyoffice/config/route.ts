import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { getProject } from '@/lib/repositories/project-repo';
import {
  ensureOnlyOfficeReport,
  getOnlyOfficeDocumentKey,
  getOnlyOfficeTemplateDecision,
  hasOnlyOfficeMainReport,
  WordTemplateRenderError,
} from '@/lib/onlyoffice-document-store';
import { createOnlyOfficeToken } from '@/lib/onlyoffice-token';

function getAppBaseUrl(request: NextRequest): string {
  const configuredUrl = process.env.ONLYOFFICE_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (configuredUrl) return configuredUrl.replace(/\/$/, '');

  const origin = request.nextUrl.origin.replace(/\/$/, '');
  if (origin === 'http://localhost:3000') return 'http://host.docker.internal:3000';

  return origin;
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
  const project = getProject(session.tenantId, projectId, session.userId);

  if (!project) {
    return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  }

  const forceOpen = request.nextUrl.searchParams.get('forceOpen') === '1';
  if (hasOnlyOfficeMainReport(projectId) && !forceOpen) {
    const templateDecision = getOnlyOfficeTemplateDecision(project);
    if (templateDecision.needsDecision) {
      return NextResponse.json({ templateDecision });
    }
  }

  try {
    await ensureOnlyOfficeReport(project);
  } catch (error) {
    if (error instanceof WordTemplateRenderError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    throw error;
  }

  const appBaseUrl = getAppBaseUrl(request);
  const documentServerUrl = getDocumentServerUrl();
  const title = `${project.name || '估价报告'}.docx`;
  const access = createOnlyOfficeToken(projectId);

  return NextResponse.json({
    documentServerUrl,
    config: {
      document: {
        fileType: 'docx',
        key: getOnlyOfficeDocumentKey(projectId),
        title,
        url: `${appBaseUrl}/api/projects/${projectId}/onlyoffice/file?access=${access}`,
      },
      documentType: 'word',
      editorConfig: {
        callbackUrl: `${appBaseUrl}/api/projects/${projectId}/onlyoffice/callback?access=${access}`,
        lang: 'zh-CN',
        mode: 'edit',
        user: {
          id: session.userId,
          name: session.username,
        },
        customization: {
          autosave: true,
          forcesave: true,
          compactHeader: false,
          compactToolbar: false,
        },
      },
      height: '100%',
      type: 'desktop',
      width: '100%',
    },
  });
});
