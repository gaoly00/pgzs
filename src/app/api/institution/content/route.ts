import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { createContentVersion, listContentVersions } from '@/lib/repositories/content-version-repo';
import type { ContentCategory, VersionStatus } from '@/types/institution-workflow';

const VERSION_STATUSES: VersionStatus[] = ['draft', 'published', 'retired'];
const CONTENT_CATEGORIES: ContentCategory[] = ['fixed', 'regional', 'market', 'method', 'policy'];

export const GET = withAuth(async (request: NextRequest, session) => {
    const { searchParams } = new URL(request.url);
    const requestedStatus = searchParams.get('status') as VersionStatus | null;
    const category = searchParams.get('category') as ContentCategory | null;
    if (requestedStatus && !VERSION_STATUSES.includes(requestedStatus)) {
        return NextResponse.json({ error: '内容状态无效' }, { status: 400 });
    }
    if (category && !CONTENT_CATEGORIES.includes(category)) {
        return NextResponse.json({ error: '内容分类无效' }, { status: 400 });
    }
    const canManage = session.role === 'admin' || session.role === 'manager';
    const contents = listContentVersions(session.tenantId, {
        status: canManage ? requestedStatus ?? undefined : 'published',
        category: category ?? undefined,
        region: searchParams.get('region') || undefined,
        propertyType: searchParams.get('propertyType') || undefined,
        effectiveOn: searchParams.get('effectiveOn') || undefined,
        contentKey: searchParams.get('contentKey') || undefined,
    });
    return NextResponse.json({ contents });
});

export const POST = withAuth(async (request: NextRequest, session) => {
    try {
        const body = await request.json();
        const content = createContentVersion(session.tenantId, {
            contentKey: body.contentKey,
            title: typeof body.title === 'string' ? body.title : '',
            category: body.category,
            region: body.region,
            propertyType: body.propertyType,
            effectiveFrom: body.effectiveFrom,
            effectiveTo: body.effectiveTo,
            body: typeof body.body === 'string' ? body.body : '',
            versionNumber: body.versionNumber,
            createdBy: session.userId,
        });
        return NextResponse.json({ content }, { status: 201 });
    } catch (error) {
        return workflowApiError(error);
    }
}, ['admin', 'manager']);
