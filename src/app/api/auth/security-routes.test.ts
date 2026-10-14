import { randomUUID } from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { getDb } from '@/lib/db/index';
import {
    createSession,
    createUser,
    findSession,
    findUserById,
} from '@/lib/auth/store';
import { createUserSession, verifySession } from '@/lib/auth/session';
import { POST as resetPassword } from '@/app/api/admin/reset-password/route';
import { POST as changePassword } from '@/app/api/auth/change-password/route';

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
        hashPassword: vi.fn(async () => 'security-new-password-hash'),
        verifyPassword: vi.fn(async () => true),
    };
});

const suffix = randomUUID().slice(0, 8);
const tenantA = `security-tenant-a-${suffix}`;
const tenantB = `security-tenant-b-${suffix}`;
const adminId = `security-admin-${suffix}`;
const memberId = `security-member-${suffix}`;
const outsiderId = `security-outsider-${suffix}`;

function request(body: Record<string, unknown>, headers?: Record<string, string>) {
    return new NextRequest('http://localhost/api/admin/reset-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
    });
}

beforeEach(() => {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare('INSERT INTO tenants (id, name, normalized_name, created_at) VALUES (?, ?, ?, ?)')
        .run(tenantA, `安全测试机构A-${suffix}`, `安全测试机构a-${suffix}`, now);
    db.prepare('INSERT INTO tenants (id, name, normalized_name, created_at) VALUES (?, ?, ?, ?)')
        .run(tenantB, `安全测试机构B-${suffix}`, `安全测试机构b-${suffix}`, now);
    createUser({
        id: adminId,
        username: `secadmin${suffix}`,
        displayName: '安全管理员',
        passwordHash: 'old-admin-hash',
        role: 'admin',
        tenantId: tenantA,
        createdAt: now,
    });
    createUser({
        id: memberId,
        username: `secmember${suffix}`,
        displayName: '安全成员',
        passwordHash: 'old-member-hash',
        role: 'valuer',
        tenantId: tenantA,
        createdAt: now,
    });
    createUser({
        id: outsiderId,
        username: `secoutsider${suffix}`,
        displayName: '外部成员',
        passwordHash: 'old-outsider-hash',
        role: 'valuer',
        tenantId: tenantB,
        createdAt: now,
    });
    vi.mocked(verifySession).mockResolvedValue({
        userId: adminId,
        username: `secadmin${suffix}`,
        role: 'admin',
        tenantId: tenantA,
    });
});

afterEach(() => {
    const db = getDb();
    db.prepare('DELETE FROM audit_logs WHERE tenant_id IN (?, ?)').run(tenantA, tenantB);
    db.prepare("DELETE FROM rate_limits WHERE key LIKE 'password-reset:%'").run();
    db.prepare('DELETE FROM users WHERE id IN (?, ?, ?)').run(adminId, memberId, outsiderId);
    db.prepare('DELETE FROM tenants WHERE id IN (?, ?)').run(tenantA, tenantB);
    vi.clearAllMocks();
});

describe('password security routes', () => {
    it('rejects anonymous and non-admin reset attempts without changing the password', async () => {
        vi.mocked(verifySession).mockResolvedValueOnce(null);
        const anonymous = await resetPassword(request({
            targetUserId: memberId,
            newPassword: 'secret2',
        }));
        expect(anonymous.status).toBe(401);
        expect(findUserById(memberId)?.passwordHash).toBe('old-member-hash');

        vi.mocked(verifySession).mockResolvedValueOnce({
            userId: memberId,
            username: `secmember${suffix}`,
            role: 'valuer',
            tenantId: tenantA,
        });
        const wrongRole = await resetPassword(request({
            targetUserId: memberId,
            newPassword: 'secret2',
        }));
        expect(wrongRole.status).toBe(403);
        expect(findUserById(memberId)?.passwordHash).toBe('old-member-hash');
    });

    it('hides cross-tenant targets and rejects cross-site authenticated mutations', async () => {
        const crossTenant = await resetPassword(request({
            targetUserId: outsiderId,
            newPassword: 'secret2',
        }));
        expect(crossTenant.status).toBe(404);
        expect(findUserById(outsiderId)?.passwordHash).toBe('old-outsider-hash');

        const crossSite = await resetPassword(request({
            targetUserId: memberId,
            newPassword: 'secret2',
        }, {
            origin: 'https://attacker.example',
            'sec-fetch-site': 'cross-site',
        }));
        expect(crossSite.status).toBe(403);
        expect(findUserById(memberId)?.passwordHash).toBe('old-member-hash');
    });

    it('allows a same-tenant admin reset and revokes the target sessions', async () => {
        const tokenHash = `security-member-session-${suffix}`;
        createSession({
            tokenHash,
            userId: memberId,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
        });

        const response = await resetPassword(request({
            username: `secmember${suffix}`,
            newPassword: 'secret2',
        }, { origin: 'http://localhost' }));

        expect(response.status).toBe(200);
        expect(findUserById(memberId)?.passwordHash).toBe('security-new-password-hash');
        expect(findSession(tokenHash)).toBeUndefined();
        const body = await response.json() as Record<string, unknown>;
        expect(body.tempPassword).toBeUndefined();
    });

    it('revokes every session after a self-service password change', async () => {
        const firstSession = `security-self-session-a-${suffix}`;
        const secondSession = `security-self-session-b-${suffix}`;
        for (const tokenHash of [firstSession, secondSession]) {
            createSession({
                tokenHash,
                userId: adminId,
                expiresAt: new Date(Date.now() + 60_000).toISOString(),
            });
        }

        const response = await changePassword(new NextRequest('http://localhost/api/auth/change-password', {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: 'http://localhost' },
            body: JSON.stringify({ oldPassword: 'secret1', newPassword: 'secret2' }),
        }));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(expect.objectContaining({ ok: true }));
        expect(findSession(firstSession)).toBeUndefined();
        expect(findSession(secondSession)).toBeUndefined();
        expect(createUserSession).toHaveBeenCalledOnce();
        expect(createUserSession).toHaveBeenCalledWith(adminId);
    });
});
