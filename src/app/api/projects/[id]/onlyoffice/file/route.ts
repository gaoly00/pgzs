import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import {
  hasOnlyOfficeMainReport,
  readOnlyOfficeReportBody,
} from '@/lib/onlyoffice-document-store';
import { verifyOnlyOfficeToken } from '@/lib/onlyoffice-token';
import { resolveOnlyOfficeProjectAccess } from '@/lib/onlyoffice-access';

function safeDownloadName(value: string): string {
  const normalized = value.replace(/[\\/:*?"<>|\r\n]+/g, '-').trim();
  return normalized || '估价报告';
}

function docxResponse(
  tenantId: string,
  projectId: string,
  downloadName?: string,
): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'Cache-Control': 'no-store',
  };
  if (downloadName) {
    const fileName = `${safeDownloadName(downloadName)}.docx`;
    headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`;
  }
  return new Response(readOnlyOfficeReportBody(tenantId, projectId), { headers });
}

const authedGet = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
  const accessPolicy = resolveOnlyOfficeProjectAccess(session.tenantId, projectId, session.userId);

  if (!accessPolicy) {
    return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  }

  if (!hasOnlyOfficeMainReport(session.tenantId, projectId)) {
    return NextResponse.json({ error: '报告文件不存在，请先绑定机构方案' }, { status: 404 });
  }
  return docxResponse(
    session.tenantId,
    projectId,
    accessPolicy.project.name || '估价报告',
  );
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id: projectId } = await context.params;
  const tenantId = request.nextUrl.searchParams.get('tenant');
  const actorId = request.nextUrl.searchParams.get('actor');
  const access = request.nextUrl.searchParams.get('access');

  if (tenantId
    && actorId
    && verifyOnlyOfficeToken(projectId, access, `report:${tenantId}:${actorId}`)
    && resolveOnlyOfficeProjectAccess(tenantId, projectId, actorId)) {
    if (!hasOnlyOfficeMainReport(tenantId, projectId)) {
      return NextResponse.json({ error: '报告文件不存在' }, { status: 404 });
    }
    return docxResponse(tenantId, projectId);
  }

  return authedGet(request, context);
}
