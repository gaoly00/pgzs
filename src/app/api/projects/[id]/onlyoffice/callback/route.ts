import { NextRequest, NextResponse } from 'next/server';
import { readOnlyOfficeReport, writeOnlyOfficeReport } from '@/lib/onlyoffice-document-store';
import { verifyOnlyOfficeToken } from '@/lib/onlyoffice-token';
import { invalidateApprovalAfterFileChange } from '@/lib/workflow-file-invalidation';
import { isOnlyOfficeMutation, resolveOnlyOfficeProjectAccess } from '@/lib/onlyoffice-access';
import { downloadOnlyOfficeFile } from '@/lib/onlyoffice-download';

interface OnlyOfficeCallbackBody {
  status?: number;
  url?: string;
  error?: number;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: projectId } = await params;
  const tenantId = request.nextUrl.searchParams.get('tenant');
  const actorId = request.nextUrl.searchParams.get('actor');
  const access = request.nextUrl.searchParams.get('access');

  const accessPolicy = tenantId && actorId
    ? resolveOnlyOfficeProjectAccess(tenantId, projectId, actorId)
    : null;
  if (!tenantId
    || !actorId
    || !verifyOnlyOfficeToken(projectId, access, `report:${tenantId}:${actorId}`)
    || !accessPolicy) {
    return NextResponse.json({ error: 1 }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as OnlyOfficeCallbackBody;
  const mutatesReport = isOnlyOfficeMutation(body.status, body.url);
  if (mutatesReport && !accessPolicy.canEditReport) {
    return NextResponse.json({ error: 1 }, { status: 403 });
  }

  if (body.error) {
    console.error('[ONLYOFFICE] callback error', body.error);
    return NextResponse.json({ error: 0 });
  }

  if (mutatesReport && body.url) {
    try {
      const file = await downloadOnlyOfficeFile(body.url);
      const previous = readOnlyOfficeReport(tenantId, projectId);
      writeOnlyOfficeReport(tenantId, projectId, file);
      if (!previous.equals(file)) {
        invalidateApprovalAfterFileChange({ tenantId, projectId, actorId, document: 'report' });
      }
    } catch (err) {
      console.error('[ONLYOFFICE] save failed', err);
      return NextResponse.json({ error: 1 });
    }
  }

  return NextResponse.json({ error: 0 });
}
