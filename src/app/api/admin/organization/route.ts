import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';

import { withAuth } from '@/lib/auth/with-auth';
import { hashPassword } from '@/lib/auth/password';
import { validateDisplayName, validatePassword, validateUsername } from '@/lib/auth/validators';
import {
  createUser,
  findUserByUsername,
  resetInstitutionUserPassword,
  transferInstitutionAdmin,
  type UserRole,
} from '@/lib/auth/store';
import {
  BUSINESS_ROLE_KEYS,
  createOrganizationUnit,
  deactivateOrganizationUnit,
  ensureTenantOrganizationDefaults,
  listOrganizationMembers,
  listOrganizationUnits,
  assignUserOrganizationUnit,
  setUserBusinessRoles,
  updateOrganizationUnit,
  type BusinessRoleKey,
} from '@/lib/organization-store';

function bodyObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function optionalId(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return typeof value === 'string' ? value : undefined;
}

function parseBusinessRoles(value: unknown): BusinessRoleKey[] | null {
  if (!Array.isArray(value) || value.some((role) => typeof role !== 'string' || !BUSINESS_ROLE_KEYS.includes(role as BusinessRoleKey))) {
    return null;
  }
  return [...new Set(value as BusinessRoleKey[])];
}

export const GET = withAuth(async (_request, session) => {
  return NextResponse.json({
    units: listOrganizationUnits(session.tenantId),
    members: listOrganizationMembers(session.tenantId),
    businessRoles: BUSINESS_ROLE_KEYS,
  });
}, ['admin']);

export const POST = withAuth(async (request: NextRequest, session) => {
  const body = bodyObject(await request.json().catch(() => ({})));
  
  // 1. 创建部门
  if (body.action === 'create_unit' && typeof body.name === 'string') {
    try {
      const unit = createOrganizationUnit({
        tenantId: session.tenantId,
        name: body.name,
        parentId: optionalId(body.parentId),
        managerUserId: optionalId(body.managerUserId),
      });
      return NextResponse.json({ ok: true, unit }, { status: 201 });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : '创建部门失败' }, { status: 400 });
    }
  }

  // 2. 创建成员
  if (body.action === 'create_member') {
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

    const username = rawUsername.trim().toLowerCase();
    if (findUserByUsername(username)) {
      return NextResponse.json({ error: '该用户名已被注册' }, { status: 409 });
    }

    const businessRoles = parseBusinessRoles(body.businessRoles) ?? ['valuer'];
    // 映射 legacyRole
    let role: UserRole = 'valuer';
    if (businessRoles.includes('final_reviewer')) {
      role = 'manager';
    } else if (businessRoles.includes('reviewer')) {
      role = 'reviewer';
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

    try {
      createUser(user);
      ensureTenantOrganizationDefaults(session.tenantId, now);
      const organizationUnitId = typeof body.organizationUnitId === 'string' && body.organizationUnitId
        ? body.organizationUnitId
        : `default:${session.tenantId}`;
      assignUserOrganizationUnit({
        tenantId: session.tenantId,
        userId: user.id,
        organizationUnitId,
      });
      setUserBusinessRoles({
        tenantId: session.tenantId,
        userId: user.id,
        roles: businessRoles,
      });

      return NextResponse.json({
        ok: true,
        message: `成员 ${username} 已创建`,
        user: { id: user.id, username, displayName: user.displayName, role, createdAt: now },
      }, { status: 201 });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : '创建成员失败' }, { status: 400 });
    }
  }

  // 3. 重置成员密码
  if (body.action === 'reset_password') {
    if (typeof body.targetUserId !== 'string') {
      return NextResponse.json({ error: '请选择需要重置密码的成员' }, { status: 400 });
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

  // 4. 转让管理员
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

  return NextResponse.json({ error: '组织操作无效' }, { status: 400 });
}, ['admin']);

export const PATCH = withAuth(async (request: NextRequest, session) => {
  const body = bodyObject(await request.json().catch(() => ({})));
  try {
    if (body.action === 'update_unit' && typeof body.unitId === 'string') {
      const unit = updateOrganizationUnit({
        tenantId: session.tenantId,
        unitId: body.unitId,
        name: typeof body.name === 'string' ? body.name : undefined,
        parentId: optionalId(body.parentId),
        managerUserId: optionalId(body.managerUserId),
      });
      return NextResponse.json({ ok: true, unit });
    }
    if (body.action === 'update_member' && typeof body.userId === 'string') {
      if (typeof body.organizationUnitId === 'string') {
        assignUserOrganizationUnit({
          tenantId: session.tenantId,
          userId: body.userId,
          organizationUnitId: body.organizationUnitId,
        });
      }
      if (body.businessRoles !== undefined) {
        const roles = parseBusinessRoles(body.businessRoles);
        if (!roles) return NextResponse.json({ error: '业务身份无效' }, { status: 400 });
        setUserBusinessRoles({ tenantId: session.tenantId, userId: body.userId, roles });
      }
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: '组织操作无效' }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : '保存组织信息失败' }, { status: 400 });
  }
}, ['admin']);

export const DELETE = withAuth(async (request: NextRequest, session) => {
  const unitId = new URL(request.url).searchParams.get('unitId');
  if (!unitId) return NextResponse.json({ error: '请选择需要停用的部门' }, { status: 400 });
  try {
    deactivateOrganizationUnit(session.tenantId, unitId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : '停用部门失败' }, { status: 400 });
  }
}, ['admin']);
