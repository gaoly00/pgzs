import { randomUUID } from 'crypto';
import * as XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { createUser, type UserRole } from '@/lib/auth/store';
import { verifySession } from '@/lib/auth/session';
import { getDb } from '@/lib/db/index';
import { setUserBusinessRoles } from '@/lib/organization-store';
import {
  getProjectCommercialSummary,
  recordProjectPayment,
  replaceProjectCommissionSplits,
  upsertProjectCommercialCard,
} from '@/lib/repositories/commercial-repo';
import { createProject, type ServerProject } from '@/lib/repositories/project-repo';
import { GET as exportMonthly } from '@/app/api/finance/export-monthly/route';
import { GET, PATCH, POST } from './route';

vi.mock('@/lib/auth/session', () => ({ verifySession: vi.fn() }));

function apiProject(tenantId: string, userId: string, id: string): ServerProject {
  const now = new Date().toISOString();
  return {
    id, tenantId, userId, name: '商务接口验收项目', projectNumber: 'COMM-API-001',
    projectType: 'market-value', valuationDate: '2026-08-01', propertyType: '住宅', gfa: null,
    address: '接口验收地址', valuationMethods: [], salesAnchors: {},
    salesResult: { unitPrice: null, totalValue: null },
    valuationConclusion: {
      methodWeights: {}, finalUnitPrice: null, finalTotalPrice: null, finalTotalPriceWan: null,
      buildingArea: null, activeMethods: [],
    },
    extractedMetrics: {}, customFields: [], status: { isDirty: false, reportGeneratedAt: null },
    basicInfo: {}, createdBy: userId, createdAt: now, updatedAt: now,
  };
}

describe('commercial API permission and export acceptance', () => {
  const suffix = randomUUID();
  const tenantId = `commercial-api-tenant-${suffix}`;
  const otherTenantId = `commercial-api-other-tenant-${suffix}`;
  const ids = {
    admin: `commercial-api-admin-${suffix}`,
    owner: `commercial-api-owner-${suffix}`,
    reviewer: `commercial-api-reviewer-${suffix}`,
    finance: `commercial-api-finance-${suffix}`,
    project: `commercial-api-project-${suffix}`,
  };

  const session = (userId: string, role: UserRole) => ({ userId, username: userId, role, tenantId });

  beforeEach(() => {
    const now = new Date().toISOString();
    getDb().prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)')
      .run(tenantId, '商务接口验收机构', now);
    const createMember = (id: string, role: UserRole) => createUser({
      id, username: id, displayName: id, passwordHash: 'api-hash', role, tenantId, createdAt: now,
    });
    createMember(ids.admin, 'admin');
    createMember(ids.owner, 'valuer');
    createMember(ids.reviewer, 'reviewer');
    createMember(ids.finance, 'valuer');
    setUserBusinessRoles({ tenantId, userId: ids.finance, roles: ['finance'] });
    createProject(tenantId, ids.owner, apiProject(tenantId, ids.owner, ids.project));
  });

  afterEach(() => {
    const db = getDb();
    for (const currentTenantId of [tenantId, otherTenantId]) {
      db.prepare('DELETE FROM projects WHERE tenant_id = ?').run(currentTenantId);
      db.prepare('DELETE FROM user_business_roles WHERE tenant_id = ?').run(currentTenantId);
      db.prepare('DELETE FROM user_organization_memberships WHERE tenant_id = ?').run(currentTenantId);
      db.prepare('DELETE FROM organization_units WHERE tenant_id = ?').run(currentTenantId);
      db.prepare('DELETE FROM users WHERE tenant_id = ?').run(currentTenantId);
      db.prepare('DELETE FROM tenants WHERE id = ?').run(currentTenantId);
    }
  });

  it('Happy Path: saves an owner-configured card, finance installment, and monthly release detail', async () => {
    vi.mocked(verifySession).mockResolvedValue(session(ids.owner, 'valuer') as never);
    const configure = await PATCH(
      new NextRequest(`http://localhost/api/projects/${ids.project}/commercial`, {
        method: 'PATCH', body: JSON.stringify({ action: 'configure_card', expectedAmountCents: 100_000 }),
      }),
      { params: Promise.resolve({ id: ids.project }) },
    );
    expect(configure.status).toBe(200);

    vi.mocked(verifySession).mockResolvedValue(session(ids.finance, 'valuer') as never);
    const splits = await PATCH(
      new NextRequest(`http://localhost/api/projects/${ids.project}/commercial`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'set_splits',
          splits: [{ userId: ids.owner, contributionRole: 'report_author', ratioBps: 3_000 }],
        }),
      }),
      { params: Promise.resolve({ id: ids.project }) },
    );
    expect(splits.status).toBe(200);

    vi.mocked(verifySession).mockResolvedValue(session(ids.reviewer, 'reviewer') as never);
    const reviewerRead = await GET(
      new NextRequest(`http://localhost/api/projects/${ids.project}/commercial`),
      { params: Promise.resolve({ id: ids.project }) },
    );
    expect(reviewerRead.status).toBe(403);
    expect(await reviewerRead.json()).toEqual({ error: '没有查看项目商务信息的权限' });

    vi.mocked(verifySession).mockResolvedValue(session(ids.admin, 'admin') as never);
    const adminRead = await GET(
      new NextRequest(`http://localhost/api/projects/${ids.project}/commercial`),
      { params: Promise.resolve({ id: ids.project }) },
    );
    expect(adminRead.status).toBe(200);

    vi.mocked(verifySession).mockResolvedValue(session(ids.owner, 'valuer') as never);
    const ownerPayment = await POST(
      new NextRequest(`http://localhost/api/projects/${ids.project}/commercial`, {
        method: 'POST', body: JSON.stringify({ amountCents: 25_000, receivedAt: '2026-08-16' }),
      }),
      { params: Promise.resolve({ id: ids.project }) },
    );
    expect(ownerPayment.status).toBe(201);
    expect((await ownerPayment.json()).payment.status).toBe('pending');

    vi.mocked(verifySession).mockResolvedValue(session(ids.finance, 'valuer') as never);
    const financePayment = await POST(
      new NextRequest(`http://localhost/api/projects/${ids.project}/commercial`, {
        method: 'POST', body: JSON.stringify({ amountCents: 25_000, receivedAt: '2026-08-16', referenceNumber: 'BANK-API-001' }),
      }),
      { params: Promise.resolve({ id: ids.project }) },
    );
    expect(financePayment.status).toBe(201);
    expect((await financePayment.json()).summary.confirmedReceivedCents).toBe(25_000);

    const monthlyExport = await exportMonthly(
      new NextRequest('http://localhost/api/finance/export-monthly?month=2026-08'),
    );
    expect(monthlyExport.status).toBe(200);
    expect(monthlyExport.headers.get('content-type')).toContain('spreadsheetml.sheet');
    const workbook = XLSX.read(Buffer.from(await monthlyExport.arrayBuffer()), { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets['月度回款与提成']);
    expect(rows).toEqual([expect.objectContaining({
      项目名称: '商务接口验收项目',
      本月确认回款: 250,
      本月可结算提成: 75,
    })]);
  });

  it('Edge Cases: rejects empty, negative, malformed, invalid-date, and unsafe financial input without saving a receipt', async () => {
    vi.mocked(verifySession).mockResolvedValue(session(ids.owner, 'valuer') as never);
    const invalidDueDate = await PATCH(
      new NextRequest(`http://localhost/api/projects/${ids.project}/commercial`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'configure_card', expectedAmountCents: 100_000, dueDate: '2026-02-30' }),
      }),
      { params: Promise.resolve({ id: ids.project }) },
    );
    expect(invalidDueDate.status).toBe(400);

    const configured = await PATCH(
      new NextRequest(`http://localhost/api/projects/${ids.project}/commercial`, {
        method: 'PATCH', body: JSON.stringify({ action: 'configure_card', expectedAmountCents: 100_000 }),
      }),
      { params: Promise.resolve({ id: ids.project }) },
    );
    expect(configured.status).toBe(200);

    vi.mocked(verifySession).mockResolvedValue(session(ids.finance, 'valuer') as never);
    const invalidPaymentBodies = [
      {},
      { amountCents: -1, receivedAt: '2026-08-16' },
      { amountCents: '25000', receivedAt: '2026-08-16' },
      { amountCents: Number.MAX_SAFE_INTEGER + 1, receivedAt: '2026-08-16' },
      { amountCents: 25_000, receivedAt: '2026-02-30' },
    ];
    for (const body of invalidPaymentBodies) {
      const response = await POST(
        new NextRequest(`http://localhost/api/projects/${ids.project}/commercial`, {
          method: 'POST', body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id: ids.project }) },
      );
      expect(response.status).toBe(400);
    }

    vi.mocked(verifySession).mockResolvedValue(session(ids.finance, 'valuer') as never);
    const invalidSplit = await PATCH(
      new NextRequest(`http://localhost/api/projects/${ids.project}/commercial`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'set_splits',
          splits: [{ userId: ids.owner, contributionRole: 'report_author', ratioBps: 10_001 }],
        }),
      }),
      { params: Promise.resolve({ id: ids.project }) },
    );
    expect(invalidSplit.status).toBe(400);
    expect(getProjectCommercialSummary(tenantId, ids.project).payments).toEqual([]);
  });

  it('Security & Multi-tenant: prevents tenant A from reading, changing, receiving for, or exporting tenant B data', async () => {
    upsertProjectCommercialCard({
      tenantId,
      projectId: ids.project,
      actorId: ids.owner,
      expectedAmountCents: 100_000,
    });
    replaceProjectCommissionSplits({
      tenantId,
      projectId: ids.project,
      actorId: ids.owner,
      splits: [{ userId: ids.owner, contributionRole: 'report_author', ratioBps: 3_000 }],
    });
    recordProjectPayment({
      tenantId,
      projectId: ids.project,
      actorId: ids.finance,
      amountCents: 25_000,
      receivedAt: '2026-08-16',
    });

    const otherOwnerId = `commercial-api-other-owner-${suffix}`;
    const otherFinanceId = `commercial-api-other-finance-${suffix}`;
    const otherProjectId = `commercial-api-other-project-${suffix}`;
    const now = new Date().toISOString();
    getDb().prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)')
      .run(otherTenantId, '商务接口隔离机构', now);
    const createOtherMember = (id: string, role: UserRole) => createUser({
      id, username: id, displayName: id, passwordHash: 'api-hash', role, tenantId: otherTenantId, createdAt: now,
    });
    createOtherMember(otherOwnerId, 'valuer');
    createOtherMember(otherFinanceId, 'valuer');
    setUserBusinessRoles({ tenantId: otherTenantId, userId: otherFinanceId, roles: ['finance'] });
    createProject(otherTenantId, otherOwnerId, apiProject(otherTenantId, otherOwnerId, otherProjectId));
    upsertProjectCommercialCard({
      tenantId: otherTenantId,
      projectId: otherProjectId,
      actorId: otherOwnerId,
      expectedAmountCents: 200_000,
    });
    replaceProjectCommissionSplits({
      tenantId: otherTenantId,
      projectId: otherProjectId,
      actorId: otherOwnerId,
      splits: [{ userId: otherOwnerId, contributionRole: 'report_author', ratioBps: 3_000 }],
    });
    recordProjectPayment({
      tenantId: otherTenantId,
      projectId: otherProjectId,
      actorId: otherFinanceId,
      amountCents: 50_000,
      receivedAt: '2026-08-16',
    });

    vi.mocked(verifySession).mockResolvedValue(session(ids.finance, 'valuer') as never);
    const otherRead = await GET(
      new NextRequest(`http://localhost/api/projects/${otherProjectId}/commercial`),
      { params: Promise.resolve({ id: otherProjectId }) },
    );
    expect(otherRead.status).toBe(404);
    const otherPayment = await POST(
      new NextRequest(`http://localhost/api/projects/${otherProjectId}/commercial`, {
        method: 'POST', body: JSON.stringify({ amountCents: 1, receivedAt: '2026-08-17' }),
      }),
      { params: Promise.resolve({ id: otherProjectId }) },
    );
    expect(otherPayment.status).toBe(404);
    const otherCardChange = await PATCH(
      new NextRequest(`http://localhost/api/projects/${otherProjectId}/commercial`, {
        method: 'PATCH', body: JSON.stringify({ action: 'configure_card', expectedAmountCents: 1 }),
      }),
      { params: Promise.resolve({ id: otherProjectId }) },
    );
    expect(otherCardChange.status).toBe(404);

    const monthlyExport = await exportMonthly(
      new NextRequest('http://localhost/api/finance/export-monthly?month=2026-08'),
    );
    expect(monthlyExport.status).toBe(200);
    const workbook = XLSX.read(Buffer.from(await monthlyExport.arrayBuffer()), { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json<{ 项目名称: string }>(workbook.Sheets['月度回款与提成']);
    expect(rows.map((row) => row.项目名称)).toEqual(['商务接口验收项目']);
  });
});
