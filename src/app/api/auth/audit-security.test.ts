import { randomUUID } from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { GET as getAdminAuditLogs } from '@/app/api/admin/audit-logs/route';
import { POST as postProjectAuditLog } from '@/app/api/projects/[id]/audit-logs/route';
import { writeAuditLog } from '@/lib/audit-logger';
import { verifySession } from '@/lib/auth/session';
import { getDb } from '@/lib/db/index';

vi.mock('@/lib/auth/session', () => ({ verifySession: vi.fn() }));

const suffix = randomUUID().slice(0, 8);
const tenantA = `audit-tenant-a-${suffix}`;
const tenantB = `audit-tenant-b-${suffix}`;

beforeEach(() => {
    vi.mocked(verifySession).mockResolvedValue({
        userId: `audit-admin-${suffix}`,
        username: `auditadmin${suffix}`,
        role: 'admin',
        tenantId: tenantA,
    });
    writeAuditLog({
        action: 'trusted.tenant_a',
        userId: `audit-admin-${suffix}`,
        username: `auditadmin${suffix}`,
        tenantId: tenantA,
        targetId: `audit-project-${suffix}`,
        targetType: 'project',
    });
    writeAuditLog({
        action: 'trusted.tenant_b',
        userId: `audit-admin-b-${suffix}`,
        username: `auditadminb${suffix}`,
        tenantId: tenantB,
        targetId: `audit-project-b-${suffix}`,
        targetType: 'project',
    });
});

afterEach(() => {
    getDb().prepare('DELETE FROM audit_logs WHERE tenant_id IN (?, ?)').run(tenantA, tenantB);
    vi.clearAllMocks();
});

describe('audit log trust boundary', () => {
    it('reports whether the non-authoritative audit mirror was written', () => {
        expect(writeAuditLog({
            action: 'mirror.success',
            userId: `audit-admin-${suffix}`,
            username: `auditadmin${suffix}`,
            tenantId: tenantA,
        })).toBe(true);

        const db = getDb();
        db.exec(`CREATE TEMP TRIGGER reject_audit_mirror_insert
            BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit mirror unavailable'); END`);
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            expect(writeAuditLog({
                action: 'mirror.failure',
                userId: `audit-admin-${suffix}`,
                username: `auditadmin${suffix}`,
                tenantId: tenantA,
            })).toBe(false);
            expect(consoleError).toHaveBeenCalled();
        } finally {
            consoleError.mockRestore();
            db.exec('DROP TRIGGER reject_audit_mirror_insert');
        }
    });

    it('returns only the authenticated administrator tenant logs', async () => {
        const response = await getAdminAuditLogs(new NextRequest('http://localhost/api/admin/audit-logs'));
        expect(response.status).toBe(200);
        const body = await response.json() as { logs: Array<{ action: string; tenantId: string }> };
        expect(body.logs).toContainEqual(expect.objectContaining({ action: 'trusted.tenant_a', tenantId: tenantA }));
        expect(body.logs).not.toContainEqual(expect.objectContaining({ tenantId: tenantB }));
    });

    it('denies client-authored formal project audit events without inserting a row', async () => {
        const before = (getDb().prepare(
            'SELECT COUNT(*) AS count FROM audit_logs WHERE tenant_id = ? AND action = ?',
        ).get(tenantA, 'workflow.final_approved') as { count: number }).count;

        const response = await postProjectAuditLog(
            new NextRequest(`http://localhost/api/projects/audit-project-${suffix}/audit-logs`, {
                method: 'POST',
                headers: { 'content-type': 'application/json', origin: 'http://localhost' },
                body: JSON.stringify({
                    action: 'workflow.final_approved',
                    details: 'forged by client',
                }),
            }),
            { params: Promise.resolve({ id: `audit-project-${suffix}` }) },
        );

        expect(response.status).toBe(405);
        expect(response.headers.get('allow')).toBe('GET');
        const after = (getDb().prepare(
            'SELECT COUNT(*) AS count FROM audit_logs WHERE tenant_id = ? AND action = ?',
        ).get(tenantA, 'workflow.final_approved') as { count: number }).count;
        expect(after).toBe(before);
    });
});
