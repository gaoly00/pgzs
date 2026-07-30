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
    request: NextRequest,
    session,
    context: { params: Promise<{ id: string }> },
) => {
    const { id: projectId } = await context.params;
    const { action, details } = await request.json().catch(() => ({}));

    const project = getProject(session.tenantId, projectId, session.userId);
    if (!project) {
        return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    if (!action) {
        return NextResponse.json({ error: 'Missing action' }, { status: 400 });
    }

    const db = getDb();
    const timestamp = new Date().toISOString();
    db.prepare(
        `INSERT INTO audit_logs (timestamp, action, user_id, username, tenant_id, detail, target_id, target_type)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
        timestamp,
        action,
        session.userId,
        session.username,
        session.tenantId,
        details || null,
        projectId,
        'project',
    );

    return NextResponse.json({ ok: true });
});
