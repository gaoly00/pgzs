import { NextRequest, NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import {
  hasCalculationWorkbook,
  readCalculationWorkbookBody,
} from '@/lib/onlyoffice-calculation-store';
import { verifyOnlyOfficeToken } from '@/lib/onlyoffice-token';
import { resolveOnlyOfficeProjectAccess } from '@/lib/onlyoffice-access';

function workbookResponse(tenantId: string, projectId: string): Response {
  return new Response(readCalculationWorkbookBody(tenantId, projectId), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `inline; filename="calculation-${projectId}.xlsx"`,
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
  const accessPolicy = resolveOnlyOfficeProjectAccess(session.tenantId, projectId, session.userId);
  if (!accessPolicy) {
    return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  }

  if (!hasCalculationWorkbook(session.tenantId, projectId)) {
    return NextResponse.json({ error: '测算工作簿不存在，请先绑定机构方案' }, { status: 404 });
  }
  return workbookResponse(session.tenantId, projectId);
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id: projectId } = await context.params;
  const tenantId = request.nextUrl.searchParams.get('tenant');
  const actorId = request.nextUrl.searchParams.get('actor');
  const access = request.nextUrl.searchParams.get('access');

  if (
    tenantId
    && actorId
    && verifyOnlyOfficeToken(projectId, access, `calculation:${tenantId}:${actorId}`)
    && resolveOnlyOfficeProjectAccess(tenantId, projectId, actorId)
  ) {
    if (!hasCalculationWorkbook(tenantId, projectId)) {
      return NextResponse.json({ error: '测算工作簿不存在' }, { status: 404 });
    }
    return workbookResponse(tenantId, projectId);
  }

  return authedGet(request, context);
}
