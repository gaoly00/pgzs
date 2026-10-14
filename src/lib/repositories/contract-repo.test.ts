import { randomUUID } from 'crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createUser } from '@/lib/auth/store';
import { getDb } from '@/lib/db/index';
import { getProjectCommercialCard, upsertProjectCommercialCard } from '@/lib/repositories/commercial-repo';
import {
  approveProjectContract,
  createContract,
  createContractTemplate,
  deleteContract,
  getContractById,
  getProjectContract,
  getContractTemplateById,
  listProjectContractEvents,
  listContracts,
  listContractsByProject,
  saveProjectContractDraft,
  submitProjectContractForApproval,
  updateContract,
  saveContractTemplate,
  generateContractNumber,
} from '@/lib/repositories/contract-repo';
import { createProject, type ServerProject } from '@/lib/repositories/project-repo';

function project(tenantId: string, userId: string, id: string): ServerProject {
  const now = new Date().toISOString();
  return {
    id, tenantId, userId, name: '合同验收项目', projectType: 'market-value', valuationDate: '2026-08-23',
    propertyType: '住宅', gfa: null, address: '合同测试地址', valuationMethods: [], salesAnchors: {},
    salesResult: { unitPrice: null, totalValue: null },
    valuationConclusion: { methodWeights: {}, finalUnitPrice: null, finalTotalPrice: null, finalTotalPriceWan: null, buildingArea: null, activeMethods: [] },
    extractedMetrics: {}, customFields: [], status: { isDirty: false, reportGeneratedAt: null }, basicInfo: {},
    createdBy: userId, createdAt: now, updatedAt: now,
  };
}

describe('project contract repository', () => {
  const suffix = randomUUID();
  const tenantId = `contract-tenant-${suffix}`;
  const userId = `contract-user-${suffix}`;
  const projectId = `contract-project-${suffix}`;

  afterEach(() => {
    vi.useRealTimers();
    const db = getDb();
    db.prepare('DELETE FROM audit_logs WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM project_contracts WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM contract_templates WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM projects WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM users WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(tenantId);
  });

  it('does not issue a number before approval and rejects invalid state transitions', () => {
    const now = new Date().toISOString();
    getDb().prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tenantId, '合同状态机构', now);
    createUser({ id: userId, username: userId, displayName: '合同作业人', passwordHash: 'hash', role: 'valuer', tenantId, createdAt: now });
    createProject(tenantId, userId, project(tenantId, userId, projectId));

    const draft = saveProjectContractDraft(tenantId, projectId, userId, {
      title: '状态测试合同',
      amountCents: 10_000,
    });
    expect(draft.contractNumber).toBe('');
    expect(() => approveProjectContract(tenantId, projectId, userId)).toThrow('只有审批中的合同可以批准');

    submitProjectContractForApproval(tenantId, projectId, userId);
    const approved = approveProjectContract(tenantId, projectId, userId);
    expect(approved.contractNumber).not.toBe('');
    expect(() => approveProjectContract(tenantId, projectId, userId)).toThrow('只有审批中的合同可以批准');
  });

  it('uses the Asia/Shanghai business date at the UTC month boundary', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-31T16:30:00.000Z'));
    const now = new Date().toISOString();
    getDb().prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tenantId, '时区测试机构', now);
    createUser({ id: userId, username: userId, displayName: '时区测试人', passwordHash: 'hash', role: 'valuer', tenantId, createdAt: now });
    const template = saveContractTemplate(tenantId, {
      name: '时区合同模板',
      numberPrefix: 'TZ',
      dateFormat: 'YYYYMMDD',
    }, userId);

    expect(generateContractNumber(tenantId, template.id)).toBe('TZ-20260901-001');
  });

  it('rolls back approval and numbering when commercial synchronization fails', () => {
    const now = new Date().toISOString();
    getDb().prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tenantId, '事务测试机构', now);
    createUser({ id: userId, username: userId, displayName: '事务测试人', passwordHash: 'hash', role: 'valuer', tenantId, createdAt: now });
    createProject(tenantId, userId, project(tenantId, userId, projectId));
    const template = saveContractTemplate(tenantId, { name: '事务合同模板' }, userId);
    saveProjectContractDraft(tenantId, projectId, userId, {
      templateId: template.id,
      title: '事务测试合同',
      amountCents: 200_000,
    });
    submitProjectContractForApproval(tenantId, projectId, userId);
    upsertProjectCommercialCard({
      tenantId,
      projectId,
      expectedAmountCents: 100_000,
      actorId: userId,
    });
    getDb().prepare(`
      INSERT INTO project_payment_events (
        id, tenant_id, project_id, amount_cents, received_at, reference_number, note,
        created_by, created_at, status, confirmed_by, confirmed_at
      ) VALUES (?, ?, ?, ?, ?, '', '', ?, ?, 'confirmed', ?, ?)
    `).run(randomUUID(), tenantId, projectId, 10_000, '2026-08-23', userId, now, userId, now);

    expect(() => approveProjectContract(tenantId, projectId, userId)).toThrow('已有已确认收款');
    expect(getProjectContract(tenantId, projectId)).toMatchObject({ status: 'under_review', contractNumber: '' });
    expect(getContractTemplateById(tenantId, template.id)?.currentSeq).toBe(0);
  });

  it('skips a number already issued by another template with the same prefix', () => {
    const secondProjectId = `${projectId}-second`;
    const now = new Date().toISOString();
    getDb().prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tenantId, '重复前缀机构', now);
    createUser({ id: userId, username: userId, displayName: '重复前缀测试人', passwordHash: 'hash', role: 'valuer', tenantId, createdAt: now });
    createProject(tenantId, userId, project(tenantId, userId, projectId));
    createProject(tenantId, userId, project(tenantId, userId, secondProjectId));
    const firstTemplate = saveContractTemplate(tenantId, { name: '模板一', numberPrefix: 'SAME' }, userId);
    const secondTemplate = saveContractTemplate(tenantId, { name: '模板二', numberPrefix: 'SAME' }, userId);

    saveProjectContractDraft(tenantId, projectId, userId, { templateId: firstTemplate.id, title: '合同一', amountCents: 1 });
    submitProjectContractForApproval(tenantId, projectId, userId);
    const first = approveProjectContract(tenantId, projectId, userId);
    saveProjectContractDraft(tenantId, secondProjectId, userId, { templateId: secondTemplate.id, title: '合同二', amountCents: 1 });
    submitProjectContractForApproval(tenantId, secondProjectId, userId);
    const second = approveProjectContract(tenantId, secondProjectId, userId);

    expect(first.contractNumber).toMatch(/^SAME-\d{6}-001$/);
    expect(second.contractNumber).toMatch(/^SAME-\d{6}-002$/);
  });

  it('rejects a template that belongs to another tenant', () => {
    const otherTenantId = `contract-other-${randomUUID()}`;
    const otherUserId = `contract-other-user-${randomUUID()}`;
    const now = new Date().toISOString();
    const db = getDb();
    db.prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tenantId, '当前机构', now);
    db.prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(otherTenantId, '其他机构', now);
    createUser({ id: userId, username: userId, displayName: '当前人员', passwordHash: 'hash', role: 'valuer', tenantId, createdAt: now });
    createUser({ id: otherUserId, username: otherUserId, displayName: '其他人员', passwordHash: 'hash', role: 'valuer', tenantId: otherTenantId, createdAt: now });
    createProject(tenantId, userId, project(tenantId, userId, projectId));
    const foreignTemplate = saveContractTemplate(otherTenantId, { name: '其他机构模板' }, otherUserId);

    try {
      expect(() => createContract(tenantId, {
        projectId,
        templateId: foreignTemplate.id,
        contractName: '越权合同',
        clientName: '委托人',
        createdBy: userId,
      })).toThrow('合同模板不存在或不属于当前机构');
    } finally {
      db.prepare('DELETE FROM contract_templates WHERE tenant_id = ?').run(otherTenantId);
      db.prepare('DELETE FROM users WHERE tenant_id = ?').run(otherTenantId);
      db.prepare('DELETE FROM tenants WHERE id = ?').run(otherTenantId);
    }
  });

  it('stores cent amounts and synchronizes the approved contract to the commercial card', () => {
    const now = new Date().toISOString();
    getDb().prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tenantId, '合同验收机构', now);
    createUser({ id: userId, username: userId, displayName: '合同作业人', passwordHash: 'hash', role: 'valuer', tenantId, createdAt: now });
    createProject(tenantId, userId, project(tenantId, userId, projectId));

    // 创建专属模板并绑定专属发号规则
    const tpl = saveContractTemplate(tenantId, {
      name: '房地产评估业务委托合同',
      numberPrefix: 'HT-PG',
      dateFormat: 'YYYYMM',
      seqDigits: 3,
      isDefault: true,
    }, userId);

    const draft = saveProjectContractDraft(tenantId, projectId, userId, {
      templateId: tpl.id,
      title: '房地产估价委托合同',
      amountCents: 1_250_000,
      clientName: '测试委托人',
      content: '合同正文',
    });
    expect(draft).toMatchObject({ title: '房地产估价委托合同', amountCents: 1_250_000, status: 'draft' });

    submitProjectContractForApproval(tenantId, projectId, userId);
    const approved = approveProjectContract(tenantId, projectId, userId);
    expect(approved).toMatchObject({ status: 'approved', amountCents: 1_250_000 });
    expect(approved.contractNumber).toMatch(/^HT-PG-\d{6}-001$/);
    expect(getProjectCommercialCard(tenantId, projectId)).toMatchObject({
      contractNumber: approved.contractNumber,
      expectedAmountCents: 1_250_000,
      requireFullPaymentBeforeIssuance: true,
    });
    expect(getProjectContract(tenantId, projectId)?.content).toBe('合同正文');
    expect(listProjectContractEvents(tenantId, projectId).map((event) => ({
      eventType: event.eventType,
      actorId: event.actorId,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
    }))).toEqual([
      { eventType: 'draft_created', actorId: userId, fromStatus: null, toStatus: 'draft' },
      { eventType: 'submitted_for_approval', actorId: userId, fromStatus: 'draft', toStatus: 'approving' },
      { eventType: 'approved', actorId: userId, fromStatus: 'approving', toStatus: 'approved' },
    ]);
  });

  it('rolls back a contract transition when strict audit logging fails', () => {
    const now = new Date().toISOString();
    const db = getDb();
    getDb().prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tenantId, '事件原子性机构', now);
    createUser({ id: userId, username: userId, displayName: '事件测试人', passwordHash: 'hash', role: 'valuer', tenantId, createdAt: now });
    createProject(tenantId, userId, project(tenantId, userId, projectId));
    saveProjectContractDraft(tenantId, projectId, userId, { title: '事件测试合同', amountCents: 1 });
    db.exec(`CREATE TEMP TRIGGER reject_contract_audit_insert
      BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit mirror unavailable'); END`);
    try {
      expect(() => submitProjectContractForApproval(tenantId, projectId, userId)).toThrow('audit mirror unavailable');
      expect(getProjectContract(tenantId, projectId)?.status).toBe('draft');
      expect(listProjectContractEvents(tenantId, projectId)).toHaveLength(1);
    } finally {
      db.exec('DROP TRIGGER reject_contract_audit_insert');
    }
  });

  it('generates sequential atomic contract numbers scoped to template rules', () => {
    const tId = `contract-seq-${randomUUID()}`;
    const now = new Date().toISOString();
    getDb().prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tId, '发号测试机构', now);

    const uId = `seq-user-${randomUUID()}`;
    createUser({ id: uId, username: uId, displayName: '发号用户', passwordHash: 'hash', role: 'valuer', tenantId: tId, createdAt: now });

    try {
      const tpl1 = saveContractTemplate(tId, {
        name: '评估类模板',
        numberPrefix: 'PG',
        dateFormat: 'YYYYMM',
        seqDigits: 3,
      }, uId);

      const tpl2 = saveContractTemplate(tId, {
        name: '咨询类模板',
        numberPrefix: 'ZX',
        dateFormat: 'YYYY',
        seqDigits: 4,
      }, uId);

      const num1 = generateContractNumber(tId, tpl1.id);
      const num2 = generateContractNumber(tId, tpl1.id);
      const numZX = generateContractNumber(tId, tpl2.id);

      expect(num1).toMatch(/^PG-\d{6}-001$/);
      expect(num2).toMatch(/^PG-\d{6}-002$/);
      expect(numZX).toMatch(/^ZX-\d{4}-0001$/);
    } finally {
      const db = getDb();
      db.prepare('DELETE FROM contract_templates WHERE tenant_id = ?').run(tId);
      db.prepare('DELETE FROM users WHERE tenant_id = ?').run(tId);
      db.prepare('DELETE FROM tenants WHERE id = ?').run(tId);
    }
  });

  it('supports multi-contract CRUD, category classification, and word template binding', () => {
    const tId = `contract-t-${randomUUID()}`;
    const uId = `contract-u-${randomUUID()}`;
    const pId = `contract-p-${randomUUID()}`;
    const now = new Date().toISOString();

    getDb().prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tId, '多合同验收机构', now);
    createUser({ id: uId, username: uId, displayName: '多合同作业人', passwordHash: 'hash', role: 'valuer', tenantId: tId, createdAt: now });
    createProject(tId, uId, project(tId, uId, pId));

    const tmpl1 = createContractTemplate(tId, {
      name: '标准估价合同模板.docx',
      category: 'business',
      filePath: '/templates/std.docx',
      fileName: 'std.docx',
      createdBy: uId,
    });

    const tmpl2 = createContractTemplate(tId, {
      name: '补充协议模板.docx',
      category: 'technical',
      filePath: '/templates/supp.docx',
      fileName: 'supp.docx',
      createdBy: uId,
    });

    try {
      // 1. Create independent / multi contracts
      const contract1 = createContract(tId, {
        projectId: pId,
        contractName: '主体估价委托合同',
        contractType: 'business',
        expectedAmountCents: 500_000,
        clientName: '委托方A',
        templateId: tmpl1.id,
        filePath: '/files/c1.docx',
        fileName: 'c1.docx',
        createdBy: uId,
      });
      expect(contract1.id).toBeDefined();
      expect(contract1.contractType).toBe('business');
      expect(contract1.templateId).toBe(tmpl1.id);
      expect(contract1.templateName).toBe('标准估价合同模板.docx');
      expect(contract1.fileName).toBe('c1.docx');

      const contract2 = createContract(tId, {
        projectId: pId,
        contractName: '补充协议',
        contractType: 'technical',
        expectedAmountCents: 50_000,
        clientName: '委托方A',
        createdBy: uId,
      });

      // 2. Query / List
      const projectContracts = listContractsByProject(tId, pId);
      expect(projectContracts.length).toBe(2);

      const filtered = listContracts({ tenantId: tId, contractType: 'business' });
      expect(filtered.total).toBe(1);
      expect(filtered.items[0].id).toBe(contract1.id);

      // 3. Update
      const updated = updateContract(tId, contract1.id, {
        contractName: '主体估价委托合同(修订版)',
        templateId: tmpl2.id,
      });
      expect(updated?.contractName).toBe('主体估价委托合同(修订版)');
      expect(updated?.templateId).toBe(tmpl2.id);

      // 4. Immutable lifecycle evidence prevents ordinary physical deletion.
      expect(() => deleteContract(tId, contract2.id)).toThrow('合同已有业务事件，不能物理删除');
      expect(getContractById(tId, contract2.id)).not.toBeNull();
      expect(listProjectContractEvents(tId, pId).some((event) => event.contractId === contract2.id)).toBe(true);
    } finally {
      const db = getDb();
      db.prepare('DELETE FROM project_contracts WHERE tenant_id = ?').run(tId);
      db.prepare('DELETE FROM contract_templates WHERE tenant_id = ?').run(tId);
      db.prepare('DELETE FROM projects WHERE tenant_id = ?').run(tId);
      db.prepare('DELETE FROM users WHERE tenant_id = ?').run(tId);
      db.prepare('DELETE FROM tenants WHERE id = ?').run(tId);
    }
  });
});
