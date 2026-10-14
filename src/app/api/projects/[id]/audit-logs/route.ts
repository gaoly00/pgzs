import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { getDb } from '@/lib/db/index';
import { getProject } from '@/lib/repositories/project-repo';

export const GET = withAuth(async (
    request: NextRequest,
    session,
    context: { params: Promise<{ id: string }> },
) => {
    const { id: projectId } = await context.params;
    const { searchParams } = new URL(request.url);
    const limit = Math.min(parseInt(searchParams.get('limit') || '50', 10), 200);

    const project = getProject(session.tenantId, projectId, session.userId);
    if (!project) {
        return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const db = getDb();
    const rows = db.prepare(
        `SELECT * FROM audit_logs
         WHERE tenant_id = ? AND target_id = ?
         ORDER BY id DESC LIMIT ?`,
    ).all(session.tenantId, projectId, limit) as any[];

    const logs = rows.map((r: any) => ({
        timestamp: r.timestamp,
        action: r.action,
        userId: r.user_id,
        username: r.username,
        details: r.detail || undefined,
    }));

    return NextResponse.json({ logs });
});

export const POST = withAuth(async (
    _request: NextRequest,
) => {
    return NextResponse.json(
        { error: '审计日志只能由服务端业务操作生成' },
        { status: 405, headers: { Allow: 'GET' } },
    );
});
