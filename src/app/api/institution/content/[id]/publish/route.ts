import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { publishContentVersion } from '@/lib/repositories/content-version-repo';

export const POST = withAuth(async (
    _request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> },
) => {
    try {
        const { id } = await params;
        const content = publishContentVersion(session.tenantId, id, session.userId);
        return NextResponse.json({ content });
    } catch (error) {
        return workflowApiError(error);
    }
}, ['admin', 'manager']);
