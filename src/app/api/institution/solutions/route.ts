import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { createSolutionVersion, listSolutionVersions } from '@/lib/repositories/solution-version-repo';
import type { VersionStatus } from '@/types/institution-workflow';

const VERSION_STATUSES: VersionStatus[] = ['draft', 'published', 'retired'];

export const GET = withAuth(async (request: NextRequest, session) => {
    const { searchParams } = new URL(request.url);
    const requestedStatus = searchParams.get('status') as VersionStatus | null;
    if (requestedStatus && !VERSION_STATUSES.includes(requestedStatus)) {
        return NextResponse.json({ error: '方案状态无效' }, { status: 400 });
    }
    const canManage = session.role === 'admin' || session.role === 'manager';
    const status = canManage ? requestedStatus ?? undefined : 'published';
    const solutions = listSolutionVersions(session.tenantId, {
        status,
        solutionKey: searchParams.get('solutionKey') || undefined,
    });
    return NextResponse.json({ solutions });
});

export const POST = withAuth(async (request: NextRequest, session) => {
    try {
        const body = await request.json();
        const solution = createSolutionVersion(session.tenantId, {
            solutionKey: body.solutionKey,
            name: typeof body.name === 'string' ? body.name : '',
            description: body.description,
            versionNumber: body.versionNumber,
            contract: body.contract,
            preflightRules: body.preflightRules,
            createdBy: session.userId,
        });
        return NextResponse.json({ solution }, { status: 201 });
    } catch (error) {
        return workflowApiError(error);
    }
}, ['admin', 'manager']);
