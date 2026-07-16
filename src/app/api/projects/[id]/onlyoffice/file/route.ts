import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { getProject } from '@/lib/repositories/project-repo';
import {
  ensureOnlyOfficeReport,
  hasOnlyOfficeMainReport,
  readOnlyOfficeReportBody,
} from '@/lib/onlyoffice-document-store';
import { verifyOnlyOfficeToken } from '@/lib/onlyoffice-token';

function docxResponse(projectId: string): Response {
  return new Response(readOnlyOfficeReportBody(projectId), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Cache-Control': 'no-store',
    },
  });
}

const authedGet = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
  const project = getProject(session.tenantId, projectId, session.userId);

  if (!project) {
    return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  }

  await ensureOnlyOfficeReport(project);
  return docxResponse(projectId);
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id: projectId } = await context.params;
  const access = request.nextUrl.searchParams.get('access');

  if (verifyOnlyOfficeToken(projectId, access)) {
    if (!hasOnlyOfficeMainReport(projectId)) {
      return NextResponse.json({ error: '报告文件不存在' }, { status: 404 });
    }
    return docxResponse(projectId);
  }

  return authedGet(request, context);
}
