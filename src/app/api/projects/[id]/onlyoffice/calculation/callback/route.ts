import { NextRequest, NextResponse } from 'next/server';

import { readCalculationWorkbook, writeCalculationWorkbook } from '@/lib/onlyoffice-calculation-store';
import { verifyOnlyOfficeToken } from '@/lib/onlyoffice-token';
import { invalidateApprovalAfterFileChange } from '@/lib/workflow-file-invalidation';
import { isOnlyOfficeMutation, resolveOnlyOfficeProjectAccess } from '@/lib/onlyoffice-access';
import { downloadOnlyOfficeFile } from '@/lib/onlyoffice-download';
import { completeOnlyOfficeForceSave } from '@/lib/onlyoffice-force-save';

interface OnlyOfficeCallbackBody {
  status?: number;
  url?: string;
  error?: number;
  userdata?: string;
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
  if (
    !tenantId
    || !actorId
    || !verifyOnlyOfficeToken(projectId, access, `calculation:${tenantId}:${actorId}`)
    || !accessPolicy
  ) {
    return NextResponse.json({ error: 1 }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as OnlyOfficeCallbackBody;
  const mutatesCalculation = isOnlyOfficeMutation(body.status, body.url);
  if (mutatesCalculation && !accessPolicy.canEditCalculation) {
    return NextResponse.json({ error: 1 }, { status: 403 });
  }
  if (body.error) {
    console.error('[ONLYOFFICE calculation] callback error', body.error);
    completeOnlyOfficeForceSave(body.userdata, new Error(`ONLYOFFICE 保存失败（错误码 ${body.error}）`));
    return NextResponse.json({ error: 0 });
  }

  if (body.status === 7) {
    completeOnlyOfficeForceSave(body.userdata, new Error('在线 Excel 强制保存失败'));
    return NextResponse.json({ error: 0 });
  }

  if (mutatesCalculation && body.url) {
    try {
      const file = await downloadOnlyOfficeFile(body.url);
      const previous = readCalculationWorkbook(tenantId, projectId);
      writeCalculationWorkbook(tenantId, projectId, file);
      if (!previous.equals(file)) {
        invalidateApprovalAfterFileChange({ tenantId, projectId, actorId, document: 'calculation' });
      }
      completeOnlyOfficeForceSave(body.userdata);
    } catch (error) {
      console.error('[ONLYOFFICE calculation] save failed', error);
      completeOnlyOfficeForceSave(
        body.userdata,
        error instanceof Error ? error : new Error('在线 Excel 文件保存失败'),
      );
      return NextResponse.json({ error: 1 });
    }
  }

  return NextResponse.json({ error: 0 });
}
