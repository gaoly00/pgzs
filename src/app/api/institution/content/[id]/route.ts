import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { getContentVersion, updateDraftContentVersion } from '@/lib/repositories/content-version-repo';

export const GET = withAuth(async (
    _request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> },
) => {
    const { id } = await params;
    const content = getContentVersion(session.tenantId, id);
    const canManage = session.role === 'admin' || session.role === 'manager';
    if (!content || (!canManage && content.status !== 'published')) {
        return NextResponse.json({ error: '内容版本不存在' }, { status: 404 });
    }
    return NextResponse.json({ content });
});

export const PATCH = withAuth(async (
    request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> },
) => {
    try {
        const { id } = await params;
        const body = await request.json();
        const allowed = [
            'title', 'category', 'region', 'propertyType',
            'effectiveFrom', 'effectiveTo', 'body', 'versionNumber',
        ] as const;
        const patch: Record<string, unknown> = {};
        for (const key of allowed) {
            if (key in body) patch[key] = body[key];
        }
        const content = updateDraftContentVersion(session.tenantId, id, patch);
        return NextResponse.json({ content });
    } catch (error) {
        return workflowApiError(error);
    }
}, ['admin', 'manager']);
