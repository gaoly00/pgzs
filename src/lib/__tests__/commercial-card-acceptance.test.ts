import { randomUUID } from 'crypto';
import { afterEach, describe, expect, it } from 'vitest';

import { createUser, type UserRole } from '@/lib/auth/store';
import { getDb } from '@/lib/db/index';
import { setUserBusinessRoles } from '@/lib/organization-store';
import {
  assertIssuancePaymentReady,
  canViewProjectCommercial,
  confirmProjectPayment,
  getProjectCommercialSummary,
  listMonthlyCommercialExportRows,
  recordProjectPayment,
  rejectProjectPayment,
  replaceProjectCommissionSplits,
  setProjectCommercialException,
  upsertProjectCommercialCard,
  voidProjectPayment,
} from '@/lib/repositories/commercial-repo';
import type { ServerProject } from '@/lib/repositories/project-repo';
import { createProject } from '@/lib/repositories/project-repo';

function acceptanceProject(tenantId: string, userId: string, id: string): ServerProject {
  const now = new Date().toISOString();
  return {
    id,
    tenantId,
    userId,
    name: '商务卡分期回款验收项目',
    projectNumber: 'COMM-ACCEPT-001',
    projectType: 'market-value',
    valuationDate: '2026-08-01',
    propertyType: '住宅',
    gfa: null,
    address: '验收测试地址',
    valuationMethods: [],
    salesAnchors: {},
    salesResult: { unitPrice: null, totalValue: null },
    valuationConclusion: {
      methodWeights: {}, finalUnitPrice: null, finalTotalPrice: null, finalTotalPriceWan: null,
      buildingArea: null, activeMethods: [],
    },
    extractedMetrics: {},
    customFields: [],
    status: { isDirty: false, reportGeneratedAt: null },
    basicInfo: {},
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
  };
}

describe('commercial card business acceptance scenario', () => {
  const suffix = randomUUID();
  const tenantId = `commercial-tenant-${suffix}`;
  const ids = {
    owner: `commercial-owner-${suffix}`,
    reviewer: `commercial-reviewer-${suffix}`,
    finance: `commercial-finance-${suffix}`,
    administrator: `commercial-admin-${suffix}`,
    project: `commercial-project-${suffix}`,
  };

  const createMember = (id: string, role: UserRole, displayName: string) => {
    createUser({
      id,
      username: id,
      displayName,
      passwordHash: 'acceptance-hash',
      role,
      tenantId,
      createdAt: new Date().toISOString(),
    });
  };

  afterEach(() => {
    const db = getDb();
    db.prepare('DELETE FROM audit_logs WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM projects WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM user_business_roles WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM user_organization_memberships WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM organization_units WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM users WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(tenantId);
  });

  it('records claims, confirms payments, releases commission dynamically, and handles rejection/void', () => {
    const now = new Date().toISOString();
    getDb().prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)')
      .run(tenantId, '商务卡验收机构', now);
    createMember(ids.owner, 'valuer', '项目作业人');
    createMember(ids.reviewer, 'reviewer', '复审人员');
    createMember(ids.finance, 'valuer', '财务人员');
    createMember(ids.administrator, 'admin', '机构管理员');
    setUserBusinessRoles({ tenantId, userId: ids.finance, roles: ['finance'] });
    createProject(tenantId, ids.owner, acceptanceProject(tenantId, ids.owner, ids.project));

    expect(canViewProjectCommercial({ tenantId, projectId: ids.project, userId: ids.owner, role: 'valuer' })).toBe(true);
    expect(canViewProjectCommercial({ tenantId, projectId: ids.project, userId: ids.finance, role: 'valuer' })).toBe(true);
    expect(canViewProjectCommercial({ tenantId, projectId: ids.project, userId: ids.reviewer, role: 'reviewer' })).toBe(false);
    expect(canViewProjectCommercial({ tenantId, projectId: ids.project, userId: ids.administrator, role: 'admin' })).toBe(true);

    upsertProjectCommercialCard({
      tenantId,
      projectId: ids.project,
      actorId: ids.owner,
      contractNumber: 'HT-COMM-001',
      expectedAmountCents: 100_000,
    });
    replaceProjectCommissionSplits({
      tenantId,
      projectId: ids.project,
      actorId: ids.finance,
      splits: [
        { userId: ids.owner, contributionRole: 'report_author', ratioBps: 3_000 },
        { userId: ids.reviewer, contributionRole: 'report_reviewer', ratioBps: 1_000 },
      ],
    });

    // 1. 作业人认领流水（待财务确认）
    expect(() => assertIssuancePaymentReady(tenantId, ids.project)).toThrow('不能正式出具');
    const claim = recordProjectPayment({
      tenantId,
      projectId: ids.project,
      actorId: ids.owner,
      amountCents: 30_000,
      receivedAt: '2026-08-10',
      referenceNumber: 'BANK-001',
      note: '群内万科评估首期款认领',
    });
    expect(claim.status).toBe('pending');

    const summaryPending = getProjectCommercialSummary(tenantId, ids.project);
    expect(summaryPending.confirmedReceivedCents).toBe(0);
    expect(summaryPending.pendingReceivedCents).toBe(30_000);

    // 2. 财务确认入账
    confirmProjectPayment({
      tenantId,
      projectId: ids.project,
      paymentId: claim.id,
      actorId: ids.finance,
    });
    expect(() => rejectProjectPayment({
      tenantId,
      projectId: ids.project,
      paymentId: claim.id,
      reason: '不能驳回已确认流水',
      actorId: ids.finance,
    })).toThrow('只有待确认收款可以驳回');

    const afterDeposit = getProjectCommercialSummary(tenantId, ids.project);
    expect(afterDeposit).toMatchObject({
      confirmedReceivedCents: 30_000,
      outstandingCents: 70_000,
      paymentRatioBps: 3000,
      isSettled: false,
    });
    // 依然未结清且未特批，签发仍被拦截
    expect(() => assertIssuancePaymentReady(tenantId, ids.project)).toThrow('不能正式出具');
    expect(afterDeposit.splits).toEqual(expect.arrayContaining([
      expect.objectContaining({ userId: ids.owner, releasedAmountCents: 9_000 }),
      expect.objectContaining({ userId: ids.reviewer, releasedAmountCents: 3_000 }),
    ]));

    // 3. 财务直接登记收款
    recordProjectPayment({
      tenantId,
      projectId: ids.project,
      actorId: ids.finance,
      amountCents: 70_000,
      receivedAt: '2026-08-25',
      referenceNumber: 'BANK-002',
    });
    const settledSummary = getProjectCommercialSummary(tenantId, ids.project);
    expect(settledSummary).toMatchObject({
      confirmedReceivedCents: 100_000,
      isSettled: true,
      paymentRatioBps: 10000,
    });
    // 结清后可正常签发
    expect(() => assertIssuancePaymentReady(tenantId, ids.project)).not.toThrow();

    // 4. 月度明细导出核算
    const monthlyRows = listMonthlyCommercialExportRows(tenantId, '2026-08');
    expect(monthlyRows).toHaveLength(2);
    expect(monthlyRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ userDisplayName: '项目作业人', commissionReleasedThisMonthCents: 30_000 }),
      expect.objectContaining({ userDisplayName: '复审人员', commissionReleasedThisMonthCents: 10_000 }),
    ]));

    // 5. 驳回测试
    const badClaim = recordProjectPayment({
      tenantId,
      projectId: ids.project,
      actorId: ids.owner,
      amountCents: 10_000,
      receivedAt: '2026-08-28',
      referenceNumber: 'WRONG-001',
    });
    rejectProjectPayment({
      tenantId,
      projectId: ids.project,
      paymentId: badClaim.id,
      reason: '经核对为其他项目款项',
      actorId: ids.finance,
    });
    const afterReject = getProjectCommercialSummary(tenantId, ids.project);
    expect(afterReject.payments.find((p) => p.id === badClaim.id)).toMatchObject({
      status: 'rejected',
      rejectionReason: '经核对为其他项目款项',
    });

    // 6. 作废已确认记录
    voidProjectPayment({
      tenantId,
      projectId: ids.project,
      paymentId: claim.id,
      reason: '银行流水冲正',
      actorId: ids.finance,
    });
    const afterVoid = getProjectCommercialSummary(tenantId, ids.project);
    expect(afterVoid.confirmedReceivedCents).toBe(70_000);

    // 7. 特批测试（未结清状态下特批放行）
    expect(() => assertIssuancePaymentReady(tenantId, ids.project)).toThrow('不能正式出具');
    setProjectCommercialException({
      tenantId,
      projectId: ids.project,
      approved: true,
      reason: '大客户战略合作，领导特批先出报告',
      actorId: ids.administrator,
    });
    expect(() => assertIssuancePaymentReady(tenantId, ids.project)).not.toThrow();
  });

  it('rolls a payment record back when strict audit logging fails', () => {
    const now = new Date().toISOString();
    const db = getDb();
    db.prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)')
      .run(tenantId, '收款审计回滚机构', now);
    createMember(ids.owner, 'valuer', '项目作业人');
    createProject(tenantId, ids.owner, acceptanceProject(tenantId, ids.owner, ids.project));
    upsertProjectCommercialCard({
      tenantId,
      projectId: ids.project,
      actorId: ids.owner,
      contractNumber: 'HT-AUDIT-ROLLBACK',
      expectedAmountCents: 100_000,
    });
    db.exec(`CREATE TEMP TRIGGER reject_payment_audit_insert
      BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit mirror unavailable'); END`);
    try {
      expect(() => recordProjectPayment({
        tenantId,
        projectId: ids.project,
        actorId: ids.owner,
        amountCents: 30_000,
        receivedAt: '2026-08-10',
        referenceNumber: 'BANK-AUDIT-ROLLBACK',
      })).toThrow('audit mirror unavailable');
      expect(db.prepare(
        'SELECT COUNT(*) AS count FROM project_payment_events WHERE tenant_id = ? AND project_id = ?',
      ).get(tenantId, ids.project)).toEqual({ count: 0 });
    } finally {
      db.exec('DROP TRIGGER reject_payment_audit_insert');
    }
  });
});
