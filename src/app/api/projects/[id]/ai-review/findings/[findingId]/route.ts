import { NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import { getProjectFileHashes } from '@/lib/project-document-files';
import { assertProjectWorkflowAccess } from '@/lib/repositories/project-workflow-repo';
import { getLatestAiReviewRun, saveAiReviewHandling } from '@/lib/ai-review/repository';

export const PATCH = withAuth(async (request, session, context) => {
  const { id: projectId, findingId } = await context.params;
  try {
    assertProjectWorkflowAccess({ tenantId: session.tenantId, projectId, userId: session.userId, role: session.role, access: 'operate' });
    const run = getLatestAiReviewRun(session.tenantId, projectId);
    if (!run || run.status !== 'completed') return NextResponse.json({ error: '没有可处理的 AI 审核结果' }, { status: 404 });
    const hashes = getProjectFileHashes(session.tenantId, projectId);
    if (run.calculationHash !== hashes.calculation || run.reportHash !== hashes.report) {
      return NextResponse.json({ error: '文件已经变化，请重新运行 AI 审核' }, { status: 409 });
    }
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const status = body.status === 'resolved' || body.status === 'retained' ? body.status : null;
    const explanation = typeof body.explanation === 'string' ? body.explanation.trim() : '';
    if (!status) return NextResponse.json({ error: '处理状态无效' }, { status: 400 });
    if (status === 'retained' && !explanation) return NextResponse.json({ error: '保留问题时必须填写说明' }, { status: 400 });
    const next = saveAiReviewHandling(session.tenantId, run.id, findingId, {
      status, explanation: explanation || null, updatedAt: new Date().toISOString(), updatedBy: session.userId,
    });
    return NextResponse.json({ run: next });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : '问题处理失败' }, { status: 400 });
  }
});
