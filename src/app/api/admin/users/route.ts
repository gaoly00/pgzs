/**
 * GET  /api/admin/users — 获取当前租户的用户列表（脱敏）
 * PATCH /api/admin/users — 修改用户角色（仅限同租户）
 *
 * 仅 admin 可修改角色，manager 可查看列表
 * 所有操作限定在当前用户所属租户范围内
 */

import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { withAuth } from '@/lib/auth/with-auth';
import {
    createUser,
    findUserById,
    findUserByUsername,
    readUsers,
    resetInstitutionUserPassword,
    transferInstitutionAdmin,
    updateUserRole,
    type UserRole,
} from '@/lib/auth/store';
import { hashPassword } from '@/lib/auth/password';
import { validateDisplayName, validatePassword, validateUsername } from '@/lib/auth/validators';
import { getTenant } from '@/lib/repositories/tenant-repo';

const VALID_ROLES: UserRole[] = ['admin', 'manager', 'reviewer', 'valuer'];

/** GET — 获取当前租户的用户列表 */
export const GET = withAuth(async (_request, session) => {
    const users = readUsers()
        .filter((u) => u.tenantId === session.tenantId)
        .map((u) => ({
            id: u.id,
            username: u.username,
            displayName: u.displayName,
            role: u.role || 'valuer',
            createdAt: u.createdAt,
        }));

    const tenant = getTenant(session.tenantId);
    return NextResponse.json({
        users,
        institution: tenant ? { id: tenant.id, name: tenant.name } : null,
    });
}, ['admin', 'manager']);

/** PATCH — 修改用户角色（仅限同租户） */
export const PATCH = withAuth(async (request: NextRequest, session) => {
    const body = await request.json();
    const { userId, role } = body;

    if (!userId || !role) {
        return NextResponse.json({ error: '缺少 userId 或 role 参数' }, { status: 400 });
    }

    if (!VALID_ROLES.includes(role)) {
        return NextResponse.json({ error: `无效角色: ${role}` }, { status: 400 });
    }

    if (role === 'admin') {
        return NextResponse.json({ error: '管理员身份只能通过“转让管理员”变更' }, { status: 400 });
    }

    if (userId === session.userId) {
        return NextResponse.json({ error: '不能修改自己的角色' }, { status: 400 });
    }

    const user = findUserById(userId);
    if (!user || user.tenantId !== session.tenantId) {
        return NextResponse.json({ error: '用户不存在' }, { status: 404 });
    }

    const oldRole = user.role || 'valuer';
    if (oldRole === 'admin') {
        return NextResponse.json({ error: '不能通过角色编辑移除机构管理员' }, { status: 400 });
    }
    updateUserRole(userId, role);

    console.log(`[admin/users PATCH] 用户 ${user.username} 角色: ${oldRole} → ${role}，操作者: ${session.username}`);

    return NextResponse.json({
        ok: true,
        message: `用户 ${user.username} 角色已更新为 ${role}`,
        user: { id: user.id, username: user.username, role },
    });
}, ['admin']);

export const POST = withAuth(async (request: NextRequest, session) => {
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    if (body.action === 'reset_password') {
        if (typeof body.targetUserId !== 'string') {
            return NextResponse.json({ error: '请选择需要重置密码的员工' }, { status: 400 });
        }
        const rawPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
        const passwordResult = validatePassword(rawPassword);
        if (!passwordResult.valid) {
            return NextResponse.json({ error: passwordResult.error }, { status: 400 });
        }
        try {
            const target = resetInstitutionUserPassword({
                tenantId: session.tenantId,
                currentAdminId: session.userId,
                targetUserId: body.targetUserId,
                newPasswordHash: await hashPassword(rawPassword),
            });
            return NextResponse.json({
                ok: true,
                message: `用户 ${target.username} 的密码已重置`,
            });
        } catch (error) {
            return NextResponse.json(
                { error: error instanceof Error ? error.message : '重置密码失败' },
                { status: 400 },
            );
        }
    }

    if (body.action === 'transfer_admin') {
        if (typeof body.targetUserId !== 'string') {
            return NextResponse.json({ error: '请选择新的机构管理员' }, { status: 400 });
        }
        try {
            const result = transferInstitutionAdmin({
                tenantId: session.tenantId,
                currentAdminId: session.userId,
                targetUserId: body.targetUserId,
            });
            return NextResponse.json({
                ok: true,
                message: `管理员已转让给 ${result.nextAdmin.username}`,
            });
        } catch (error) {
            return NextResponse.json(
                { error: error instanceof Error ? error.message : '管理员转让失败' },
                { status: 400 },
            );
        }
    }

    if (body.action === 'create_employee') {
        const rawUsername = typeof body.username === 'string' ? body.username : '';
        const rawDisplayName = typeof body.displayName === 'string' ? body.displayName : '';
        const rawPassword = typeof body.password === 'string' ? body.password : '';
        const usernameResult = validateUsername(rawUsername);
        if (!usernameResult.valid) {
            return NextResponse.json({ error: usernameResult.error }, { status: 400 });
        }
        const displayNameResult = validateDisplayName(rawDisplayName);
        if (!displayNameResult.valid) {
            return NextResponse.json({ error: displayNameResult.error }, { status: 400 });
        }
        const passwordResult = validatePassword(rawPassword);
        if (!passwordResult.valid) {
            return NextResponse.json({ error: passwordResult.error }, { status: 400 });
        }
        const rawRole = body.role;
        if (rawRole !== 'manager' && rawRole !== 'reviewer' && rawRole !== 'valuer') {
            return NextResponse.json({ error: '员工角色无效' }, { status: 400 });
        }
        const role: UserRole = rawRole;
        const username = rawUsername.trim().toLowerCase();
        if (findUserByUsername(username)) {
            return NextResponse.json({ error: '该用户名已被注册' }, { status: 409 });
        }
        const now = new Date().toISOString();
        const user = {
            id: uuidv4(),
            username,
            displayName: rawDisplayName.trim(),
            passwordHash: await hashPassword(rawPassword),
            role,
            tenantId: session.tenantId,
            createdAt: now,
        };
        createUser(user);
        return NextResponse.json({
            ok: true,
            message: `员工 ${username} 已创建`,
            user: { id: user.id, username, displayName: user.displayName, role, createdAt: now },
        }, { status: 201 });
    }

    return NextResponse.json({ error: '用户管理操作无效' }, { status: 400 });
}, ['admin']);
