/**
 * GET  /api/projects/[id]/audit-logs — 获取项目审计日志
 * POST /api/projects/[id]/audit-logs — 写入项目活动日志
 */

import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { getDb } from '@/lib/db/index';

export const GET = withAuth(async (request: NextRequest, session, context: { params: Promise<{ id: string }> }) => {
    const { id: projectId } = await context.params;
    const { searchParams } = new URL(request.url);
    const limit = Math.min(parseInt(searchParams.get('limit') || '50', 10), 200);

    const db = getDb();
    const rows = db.prepare(
        `SELECT * FROM audit_logs
         WHERE tenant_id = ? AND target_id = ?
         ORDER BY id DESC LIMIT ?`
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

/** POST — 写入项目活动日志（供前端各方法页调用） */
export const POST = withAuth(async (request: NextRequest, session, context: { params: Promise<{ id: string }> }) => {
    const { id: projectId } = await context.params;
    const { action, details } = await request.json().catch(() => ({}));

    if (!action) {
        return NextResponse.json({ error: '缺少 action 字段' }, { status: 400 });
    }

    const db = getDb();
    const timestamp = new Date().toISOString();
    db.prepare(
        `INSERT INTO audit_logs (timestamp, action, user_id, username, tenant_id, detail, target_id, target_type)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(timestamp, action, session.userId, session.username, session.tenantId, details || null, projectId, 'project');

    return NextResponse.json({ ok: true });
});
