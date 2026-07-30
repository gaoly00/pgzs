import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { getSolutionVersion, updateDraftSolutionVersion } from '@/lib/repositories/solution-version-repo';
import { deleteDraftSolution } from '@/lib/solution-asset-service';

export const GET = withAuth(async (
    _request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> },
) => {
    const { id } = await params;
    const solution = getSolutionVersion(session.tenantId, id);
    const canManage = session.role === 'admin' || session.role === 'manager';
    if (!solution || (!canManage && solution.status !== 'published')) {
        return NextResponse.json({ error: '方案版本不存在' }, { status: 404 });
    }
    return NextResponse.json({ solution });
});

export const DELETE = withAuth(async (
    _request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> },
) => {
    try {
        const { id } = await params;
        const result = deleteDraftSolution(session.tenantId, id);
        return NextResponse.json(result);
    } catch (error) {
        return workflowApiError(error);
    }
}, ['admin', 'manager']);

export const PATCH = withAuth(async (
    request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> },
) => {
    try {
        const { id } = await params;
        const body = await request.json();
        const allowed = ['name', 'description', 'versionNumber', 'contract', 'preflightRules'] as const;
        const patch: Record<string, unknown> = {};
        for (const key of allowed) {
            if (key in body) patch[key] = body[key];
        }
        const solution = updateDraftSolutionVersion(session.tenantId, id, patch);
        return NextResponse.json({ solution });
    } catch (error) {
        return workflowApiError(error);
    }
}, ['admin', 'manager']);
