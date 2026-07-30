import { NextRequest, NextResponse } from 'next/server';

import { downloadOnlyOfficeFile } from '@/lib/onlyoffice-download';
import { completeOnlyOfficeForceSave } from '@/lib/onlyoffice-force-save';
import {
  getOnlyOfficeReviewTokenScope,
  parseReviewDocumentKind,
  resolveOnlyOfficeReviewAccess,
} from '@/lib/onlyoffice-review-access';
import { verifyOnlyOfficeToken } from '@/lib/onlyoffice-token';
import { writeReviewWorkingCopy } from '@/lib/review-artifact-store';

interface OnlyOfficeCallbackBody {
  status?: number;
  url?: string;
  error?: number;
  userdata?: string;
}

function isMutation(body: OnlyOfficeCallbackBody): body is OnlyOfficeCallbackBody & { url: string } {
  return (body.status === 2 || body.status === 6) && Boolean(body.url);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; submissionId: string; kind: string }> },
) {
  const { id: projectId, submissionId, kind: rawKind } = await params;
  const kind = parseReviewDocumentKind(rawKind);
  const tenantId = request.nextUrl.searchParams.get('tenant');
  const actorId = request.nextUrl.searchParams.get('actor');
  const access = request.nextUrl.searchParams.get('access');
  if (!kind || !tenantId || !actorId) return NextResponse.json({ error: 1 }, { status: 403 });

  const tokenScope = getOnlyOfficeReviewTokenScope({ tenantId, actorId, submissionId, kind });
  const accessPolicy = verifyOnlyOfficeToken(projectId, access, tokenScope)
    ? resolveOnlyOfficeReviewAccess({ tenantId, projectId, submissionId, actorId, kind })
    : null;
  if (!accessPolicy) return NextResponse.json({ error: 1 }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as OnlyOfficeCallbackBody;
  if (body.error) {
    completeOnlyOfficeForceSave(body.userdata, new Error(`ONLYOFFICE 审核文件保存失败（错误码 ${body.error}）`));
    return NextResponse.json({ error: 0 });
  }
  if (body.status === 7) {
    completeOnlyOfficeForceSave(body.userdata, new Error('ONLYOFFICE 审核文件强制保存失败'));
    return NextResponse.json({ error: 0 });
  }

  if (isMutation(body)) {
    try {
      const bytes = await downloadOnlyOfficeFile(body.url);
      writeReviewWorkingCopy({ tenantId, projectId, submissionId, kind, bytes });
      completeOnlyOfficeForceSave(body.userdata);
    } catch (error) {
      completeOnlyOfficeForceSave(
        body.userdata,
        error instanceof Error ? error : new Error('ONLYOFFICE 审核文件保存失败'),
      );
      return NextResponse.json({ error: 1 });
    }
  }

  return NextResponse.json({ error: 0 });
}
