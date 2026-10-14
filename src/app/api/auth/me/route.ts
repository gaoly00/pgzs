/**
 * GET /api/auth/me
 * 返回当前登录用户信息
 */

import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { findUserById, updateUserDisplayName } from '@/lib/auth/store';
import { validateDisplayName } from '@/lib/auth/validators';
import { getUserBusinessRoles, getUserOrganizationUnitId } from '@/lib/organization-store';

export const GET = withAuth(async (_request, session) => {
    const user = findUserById(session.userId);
    return NextResponse.json({
        userId: session.userId,
        username: session.username,
        displayName: user?.displayName || session.username,
        role: session.role,
        tenantId: session.tenantId,
        businessRoles: getUserBusinessRoles(session.tenantId, session.userId),
        organizationUnitId: getUserOrganizationUnitId(session.tenantId, session.userId),
    });
});

export const PATCH = withAuth(async (request, session) => {
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const result = validateDisplayName(body.displayName);
    if (!result.valid) {
        return NextResponse.json({ error: result.error }, { status: 400 });
    }

    const displayName = (body.displayName as string).trim();
    if (!updateUserDisplayName(session.userId, displayName)) {
        return NextResponse.json({ error: '用户不存在' }, { status: 404 });
    }
    return NextResponse.json({ ok: true, displayName });
});
