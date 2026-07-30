import { NextRequest, NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import { getSolutionVersion, publishSolutionVersion } from '@/lib/repositories/solution-version-repo';
import {
  publishSolutionFiles,
  rollbackUncommittedPublishedSolutionFiles,
} from '@/lib/solution-file-store';

export const POST = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id } = await params;
  const solution = getSolutionVersion(session.tenantId, id);
  if (!solution) return NextResponse.json({ error: '方案版本不存在' }, { status: 404 });
  if (solution.status !== 'draft') return NextResponse.json({ error: '只有草稿方案可以发布' }, { status: 409 });
  if (!solution.excel || !solution.word) return NextResponse.json({ error: '发布前必须上传 Excel 和 Word 母版' }, { status: 422 });

  let filesCreated = false;
  try {
    const finalized = publishSolutionFiles(session.tenantId, id, solution.excel, solution.word);
    filesCreated = true;
    const published = publishSolutionVersion(session.tenantId, id, session.userId, {
      excel: finalized.excel,
      word: finalized.word,
      contract: finalized.contract,
      preflightRules: finalized.preflight,
    });
    return NextResponse.json({ solution: published, preflight: finalized.preflight });
  } catch (error) {
    if (filesCreated && getSolutionVersion(session.tenantId, id)?.status === 'draft') {
      rollbackUncommittedPublishedSolutionFiles(session.tenantId, id);
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : '方案发布失败' }, { status: 422 });
  }
}, ['admin', 'manager']);
