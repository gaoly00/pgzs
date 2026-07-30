import { randomUUID } from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { getDb } from '@/lib/db/index';
import { createUser, findUserById, findUserByUsername } from '@/lib/auth/store';
import { createUserSession, verifySession } from '@/lib/auth/session';
import { POST as register } from '@/app/api/auth/register/route';
import { GET as getMe, PATCH as updateMe } from '@/app/api/auth/me/route';
import { GET as listUsers, POST as manageUsers } from '@/app/api/admin/users/route';

vi.mock('@/lib/auth/session', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/auth/session')>();
    return {
        ...actual,
        createUserSession: vi.fn(),
        verifySession: vi.fn(),
    };
});

vi.mock('@/lib/auth/password', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/auth/password')>();
    return {
        ...actual,
        hashPassword: vi.fn(async () => 'test-password-hash'),
    };
});

const ADMIN_ID = 'display-name-route-admin';
const TENANT_ID = 'display-name-route-tenant';

beforeEach(() => {
    const db = getDb();
    db.prepare(
        `INSERT OR IGNORE INTO tenants (id, name, normalized_name, created_at)
         VALUES (?, ?, ?, ?)`,
    ).run(TENANT_ID, '显示姓名路由测试机构', '显示姓名路由测试机构', new Date().toISOString());
    createUser({
        id: ADMIN_ID,
        username: 'dnadmin1',
        displayName: '原管理员',
        passwordHash: 'hash',
        role: 'admin',
        tenantId: TENANT_ID,
        createdAt: new Date().toISOString(),
    });
    vi.mocked(verifySession).mockResolvedValue({
        userId: ADMIN_ID,
        username: 'dnadmin1',
        role: 'admin',
        tenantId: TENANT_ID,
    });
});

afterEach(() => {
    const db = getDb();
    db.prepare("DELETE FROM users WHERE username LIKE 'dnroute%' OR id = ?").run(ADMIN_ID);
    db.prepare("DELETE FROM tenants WHERE name LIKE '显示姓名注册测试机构%' OR id = ?").run(TENANT_ID);
    db.prepare("DELETE FROM rate_limits WHERE key LIKE 'register:display-name-route-%'").run();
    vi.clearAllMocks();
});

describe('display name API routes', () => {
    it('requires and trims displayName during registration', async () => {
        const suffix = randomUUID().slice(0, 8);
        const username = `dnroute${suffix}`;
        const institutionName = `显示姓名注册测试机构${suffix}`;
        const response = await register(new NextRequest('http://localhost/api/auth/register', {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                'x-forwarded-for': `display-name-route-${suffix}`,
            },
            body: JSON.stringify({
                username,
                password: 'secret1',
                displayName: '  张三  ',
                institutionName,
            }),
        }));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(expect.objectContaining({
            username,
            displayName: '张三',
        }));
        expect(findUserByUsername(username)?.displayName).toBe('张三');
        expect(createUserSession).toHaveBeenCalledOnce();

        const missingName = await register(new NextRequest('http://localhost/api/auth/register', {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                'x-forwarded-for': `display-name-route-missing-${suffix}`,
            },
            body: JSON.stringify({
                username: `dnroute2${suffix}`,
                password: 'secret1',
                institutionName: `${institutionName}二`,
            }),
        }));
        expect(missingName.status).toBe(400);
    });

    it('returns and updates only the current user displayName', async () => {
        const getResponse = await getMe(new NextRequest('http://localhost/api/auth/me'));
        expect(await getResponse.json()).toEqual(expect.objectContaining({ displayName: '原管理员' }));

        getDb().prepare('UPDATE users SET display_name = NULL WHERE id = ?').run(ADMIN_ID);
        const legacyResponse = await getMe(new NextRequest('http://localhost/api/auth/me'));
        expect(await legacyResponse.json()).toEqual(expect.objectContaining({ displayName: 'dnadmin1' }));

        const patchResponse = await updateMe(new NextRequest('http://localhost/api/auth/me', {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ displayName: '  李四  ', role: 'valuer', userId: 'someone-else' }),
        }));
        expect(patchResponse.status).toBe(200);
        expect(await patchResponse.json()).toEqual({ ok: true, displayName: '李四' });
        expect(findUserById(ADMIN_ID)).toEqual(expect.objectContaining({
            displayName: '李四',
            role: 'admin',
        }));

        const invalidResponse = await updateMe(new NextRequest('http://localhost/api/auth/me', {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ displayName: '李' }),
        }));
        expect(invalidResponse.status).toBe(400);
        expect(findUserById(ADMIN_ID)?.displayName).toBe('李四');
    });

    it('requires displayName when an administrator creates an employee', async () => {
        const suffix = randomUUID().slice(0, 8);
        const username = `dnroute${suffix}`;
        const response = await manageUsers(new NextRequest('http://localhost/api/admin/users', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                action: 'create_employee',
                username,
                displayName: '  王五  ',
                password: 'secret1',
                role: 'reviewer',
            }),
        }));
        expect(response.status).toBe(201);
        expect(await response.json()).toEqual(expect.objectContaining({
            user: expect.objectContaining({ username, displayName: '王五', role: 'reviewer' }),
        }));

        const listResponse = await listUsers(new NextRequest('http://localhost/api/admin/users'));
        const listBody = await listResponse.json() as { users: Array<{ username: string; displayName: string }> };
        expect(listBody.users).toContainEqual(expect.objectContaining({ username, displayName: '王五' }));

        const missingName = await manageUsers(new NextRequest('http://localhost/api/admin/users', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                action: 'create_employee',
                username: `dnroute2${suffix}`,
                password: 'secret1',
                role: 'valuer',
            }),
        }));
        expect(missingName.status).toBe(400);
    });
});
