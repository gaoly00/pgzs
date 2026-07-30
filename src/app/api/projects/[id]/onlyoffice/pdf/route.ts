import { NextRequest, NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import { convertDocxUrlToPdf } from '@/lib/onlyoffice-conversion';
import { getOnlyOfficeDocumentKey, hasOnlyOfficeMainReport } from '@/lib/onlyoffice-document-store';
import { createOnlyOfficeToken } from '@/lib/onlyoffice-token';
import { resolveOnlyOfficeProjectAccess } from '@/lib/onlyoffice-access';
import { resolveOnlyOfficeAppBaseUrl } from '@/lib/onlyoffice-public-url';

function getAppBaseUrl(request: NextRequest): string {
  const configuredUrl = process.env.ONLYOFFICE_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  return resolveOnlyOfficeAppBaseUrl(request.nextUrl.origin, configuredUrl);
}

function getDocumentServerUrl(): string {
  return (process.env.NEXT_PUBLIC_ONLYOFFICE_DOCS_URL || 'http://localhost:8080').replace(/\/$/, '');
}

function safeDownloadName(value: string): string {
  const normalized = value.replace(/[\\/:*?"<>|\r\n]+/g, '-').trim();
  return normalized || '估价报告';
}

export const GET = withAuth(async (
  request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
  const accessPolicy = resolveOnlyOfficeProjectAccess(session.tenantId, projectId, session.userId);
  if (!accessPolicy) return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  if (!hasOnlyOfficeMainReport(session.tenantId, projectId)) {
    return NextResponse.json({ error: '报告文件不存在，请先生成报告' }, { status: 404 });
  }

  try {
    const tenant = encodeURIComponent(session.tenantId);
    const actor = encodeURIComponent(session.userId);
    const access = createOnlyOfficeToken(projectId, `report:${session.tenantId}:${session.userId}`);
    const sourceUrl = `${getAppBaseUrl(request)}/api/projects/${projectId}/onlyoffice/file?tenant=${tenant}&actor=${actor}&access=${access}`;
    const title = `${safeDownloadName(accessPolicy.project.name || '估价报告')}.docx`;
    const bytes = await convertDocxUrlToPdf({
      documentServerUrl: getDocumentServerUrl(),
      sourceUrl,
      key: getOnlyOfficeDocumentKey(session.tenantId, projectId),
      title,
    });
    const fileName = `${safeDownloadName(accessPolicy.project.name || '估价报告')}.pdf`;
    const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return new Response(body, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : 'PDF 生成失败',
    }, { status: 502 });
  }
});
