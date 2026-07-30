import { NextRequest, NextResponse } from 'next/server';

import {
  getOnlyOfficeReviewTokenScope,
  parseReviewDocumentKind,
  resolveOnlyOfficeReviewAccess,
} from '@/lib/onlyoffice-review-access';
import { verifyOnlyOfficeToken } from '@/lib/onlyoffice-token';
import { readReviewWorkingCopy } from '@/lib/review-artifact-store';

function fileResponse(bytes: Buffer, submissionId: string, kind: 'word' | 'excel'): Response {
  const isWord = kind === 'word';
  return new Response(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, {
    headers: {
      'Content-Type': isWord
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `inline; filename="review-${submissionId}.${isWord ? 'docx' : 'xlsx'}"`,
      'Cache-Control': 'no-store',
    },
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; submissionId: string; kind: string }> },
) {
  const { id: projectId, submissionId, kind: rawKind } = await params;
  const kind = parseReviewDocumentKind(rawKind);
  const tenantId = request.nextUrl.searchParams.get('tenant');
  const actorId = request.nextUrl.searchParams.get('actor');
  const access = request.nextUrl.searchParams.get('access');
  if (!kind || !tenantId || !actorId) {
    return NextResponse.json({ error: '审核文件不存在' }, { status: 404 });
  }

  const tokenScope = getOnlyOfficeReviewTokenScope({ tenantId, actorId, submissionId, kind });
  const accessPolicy = verifyOnlyOfficeToken(projectId, access, tokenScope)
    ? resolveOnlyOfficeReviewAccess({ tenantId, projectId, submissionId, actorId, kind })
    : null;
  if (!accessPolicy) return NextResponse.json({ error: '审核文件不存在' }, { status: 404 });

  try {
    return fileResponse(readReviewWorkingCopy({
      tenantId,
      projectId,
      submissionId,
      kind,
    }), submissionId, kind);
  } catch {
    return NextResponse.json({ error: '审核文件不存在' }, { status: 404 });
  }
}
