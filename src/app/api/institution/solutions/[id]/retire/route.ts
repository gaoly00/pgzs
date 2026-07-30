import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { retireSolutionVersion } from '@/lib/repositories/solution-version-repo';

export const POST = withAuth(async (
    _request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> },
) => {
    try {
        const { id } = await params;
        const solution = retireSolutionVersion(session.tenantId, id);
        return NextResponse.json({ solution });
    } catch (error) {
        return workflowApiError(error);
    }
}, ['admin', 'manager']);
