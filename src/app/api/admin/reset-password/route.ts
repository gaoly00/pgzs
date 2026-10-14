/**
 * POST /api/admin/reset-password
 * 当前机构管理员重置同机构成员密码。
 */

import { NextRequest, NextResponse } from 'next/server';
import { AuditAction, writeAuditLog } from '@/lib/audit-logger';
import { hashPassword } from '@/lib/auth/password';
import { checkRateLimit } from '@/lib/auth/rate-limiter';
import {
    findUserById,
    findUserByUsername,
    resetInstitutionUserPassword,
} from '@/lib/auth/store';
import { validatePassword } from '@/lib/auth/validators';
import { withAuth } from '@/lib/auth/with-auth';

const RESET_LIMIT = 10;
const RESET_WINDOW_MS = 15 * 60 * 1000;

export const POST = withAuth(async (request: NextRequest, session) => {
    const rateResult = checkRateLimit(
        `password-reset:${session.tenantId}:${session.userId}`,
        RESET_LIMIT,
        RESET_WINDOW_MS,
    );
    if (!rateResult.allowed) {
        const retryAfterSec = Math.ceil(rateResult.retryAfterMs / 1000);
        return NextResponse.json(
            { error: `请求过于频繁，请 ${retryAfterSec} 秒后重试` },
            { status: 429, headers: { 'Retry-After': String(retryAfterSec) } },
        );
    }

    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const target = typeof body.targetUserId === 'string'
        ? findUserById(body.targetUserId)
        : typeof body.username === 'string'
            ? findUserByUsername(body.username.trim().toLowerCase())
            : undefined;

    if (!target || target.tenantId !== session.tenantId) {
        return NextResponse.json({ error: '目标用户不存在' }, { status: 404 });
    }

    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const passwordResult = validatePassword(newPassword);
    if (!passwordResult.valid) {
        return NextResponse.json({ error: passwordResult.error }, { status: 400 });
    }

    try {
        const updatedTarget = resetInstitutionUserPassword({
            tenantId: session.tenantId,
            currentAdminId: session.userId,
            targetUserId: target.id,
            newPasswordHash: await hashPassword(newPassword),
        });
        writeAuditLog({
            action: AuditAction.PASSWORD_RESET,
            userId: session.userId,
            username: session.username,
            tenantId: session.tenantId,
            targetId: updatedTarget.id,
            targetType: 'user',
            details: `管理员重置用户 ${updatedTarget.username} 的密码，目标用户现有会话已撤销`,
        });
        return NextResponse.json({
            ok: true,
            username: updatedTarget.username,
            message: `用户 "${updatedTarget.username}" 的密码已重置`,
        });
    } catch (error) {
        return NextResponse.json(
            { error: error instanceof Error ? error.message : '密码重置失败' },
            { status: 400 },
        );
    }
}, ['admin']);
