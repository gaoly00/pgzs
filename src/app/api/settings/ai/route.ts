import { NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import {
  deleteAiService,
  getAiReviewPolicy,
  getAiServiceSummary,
  saveAiReviewPolicy,
  saveAiService,
} from '@/lib/ai-review/repository';
import type { AiServiceScope } from '@/types/ai-review';

function requestedScope(request: Request): AiServiceScope {
  return new URL(request.url).searchParams.get('scope') === 'institution' ? 'institution' : 'personal';
}

function assertScopeAccess(scope: AiServiceScope, role: string): void {
  if (scope === 'institution' && role !== 'admin') throw new Error('只有机构管理员可以管理机构 AI 服务');
}

export const GET = withAuth(async (request, session) => {
  const scope = requestedScope(request);
  try { assertScopeAccess(scope, session.role); } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 403 });
  }
  return NextResponse.json({
    service: getAiServiceSummary(session.tenantId, scope, scope === 'personal' ? session.userId : undefined),
    policy: getAiReviewPolicy(session.tenantId),
  });
});

export const PUT = withAuth(async (request, session) => {
  const scope = requestedScope(request);
  try { assertScopeAccess(scope, session.role); } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 403 });
  }
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const provider = body.provider === 'deepseek' ? 'deepseek' : 'openai';
  const baseUrl = provider === 'deepseek' ? 'https://api.deepseek.com' : 'https://api.openai.com/v1';
  const model = typeof body.model === 'string' ? body.model.trim() : '';
  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  if (!model) return NextResponse.json({ error: '请填写模型名称' }, { status: 400 });
  if (provider === 'deepseek' && model !== 'deepseek-chat') {
    return NextResponse.json({ error: '当前 DeepSeek 审核仅支持 deepseek-chat' }, { status: 400 });
  }
  try {
    const service = saveAiService({
      tenantId: session.tenantId, scope, userId: scope === 'personal' ? session.userId : undefined,
      provider, baseUrl, model, apiKey: apiKey || undefined, enabled: body.enabled !== false,
    });
    const policy = scope === 'institution' && body.policy && typeof body.policy === 'object'
      ? saveAiReviewPolicy({
          tenantId: session.tenantId, updatedBy: session.userId,
          requireBeforeReview: (body.policy as Record<string, unknown>).requireBeforeReview !== false,
          allowPersonalService: (body.policy as Record<string, unknown>).allowPersonalService !== false,
        })
      : getAiReviewPolicy(session.tenantId);
    return NextResponse.json({ service, policy });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'AI 服务保存失败' }, { status: 400 });
  }
});

export const DELETE = withAuth(async (request, session) => {
  const scope = requestedScope(request);
  try { assertScopeAccess(scope, session.role); } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 403 });
  }
  deleteAiService(session.tenantId, scope, scope === 'personal' ? session.userId : undefined);
  return NextResponse.json({ ok: true });
});
