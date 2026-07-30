import { NextRequest, NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import { getSolutionVersion } from '@/lib/repositories/solution-version-repo';
import { readStoredAsset, type SolutionAssetKind } from '@/lib/solution-file-store';
import { deleteDraftSolutionAsset } from '@/lib/solution-asset-service';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { logger } from '@/lib/logger';

export const GET = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string; kind: string }> },
) => {
  const { id, kind } = await params;
  if (kind !== 'excel' && kind !== 'word') return NextResponse.json({ error: '文件类型无效' }, { status: 400 });
  const solution = getSolutionVersion(session.tenantId, id);
  const canManage = session.role === 'admin' || session.role === 'manager';
  if (!solution || (!canManage && solution.status !== 'published')) {
    return NextResponse.json({ error: '方案版本不存在' }, { status: 404 });
  }
  const file = solution[kind as SolutionAssetKind];
  if (!file) return NextResponse.json({ error: '方案尚未上传该文件' }, { status: 404 });
  try {
    const bytes = readStoredAsset(file);
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': kind === 'excel'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : '读取方案文件失败' }, { status: 409 });
  }
});

export const DELETE = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string; kind: string }> },
) => {
  const { id, kind } = await params;
  if (kind !== 'excel' && kind !== 'word') {
    return NextResponse.json({ error: '文件类型无效' }, { status: 400 });
  }
  try {
    const result = deleteDraftSolutionAsset(session.tenantId, id, kind);
    if (result.cleanupPending) {
      logger.warn('Solution asset metadata deleted but staged file cleanup is pending', {
        tenantId: session.tenantId,
        solutionVersionId: id,
        kind,
      });
    }
    return NextResponse.json({ solution: result.solution, cleanupPending: result.cleanupPending || undefined });
  } catch (error) {
    return workflowApiError(error);
  }
}, ['admin', 'manager']);
