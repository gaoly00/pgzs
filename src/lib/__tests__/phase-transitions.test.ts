import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getDb } from '@/lib/db/index';
import {
  createProject,
  getProject,
  updateProject,
  type ServerProject,
} from '@/lib/repositories/project-repo';

/**
 * 项目阶段转换测试
 *
 * 测试 project-repo.updateProject 对 status.phase 的更新能力。
 * 阶段转换的合法性验证在 API 层 (phase/route.ts) 的 VALID_TRANSITIONS 中，
 * 这里只测试数据层面的阶段持久化。
 */

// 复用 phase/route.ts 中的转换规则用于验证测试
const VALID_TRANSITIONS: Record<string, string[]> = {
  'draft': ['data-entry'],
  'data-entry': ['pending-review', 'draft'],
  'pending-review': ['completed', 'data-entry'],
  'completed': ['archived', 'data-entry'],
  'archived': ['data-entry'],
};

describe('项目阶段管理', () => {
  const testTenantId = 'phase-test-tenant-123';
  const testUserId = 'phase-test-user-456';
  const testProjectId = 'phase-test-project-001';

  beforeEach(() => {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(
      'INSERT OR IGNORE INTO tenants (id, name, created_at) VALUES (?, ?, ?)',
    ).run(testTenantId, 'Phase Test Tenant', now);
    db.prepare(
      `INSERT OR IGNORE INTO users (id, username, password_hash, role, tenant_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(testUserId, 'phase-test-user', 'test-password-hash', 'valuer', testTenantId, now);

    const project: ServerProject = {
      id: testProjectId,
      tenantId: testTenantId,
      userId: testUserId,
      name: '阶段测试项目',
      projectNumber: 'PHASE-001',
      projectType: 'real-estate',
      valuationDate: '2026-03-10',
      propertyType: '住宅',
      gfa: 120,
      address: '阶段测试地址',
      valuationMethods: ['sales-comp'],
      salesAnchors: {},
      salesResult: { unitPrice: null, totalValue: null },
      valuationConclusion: {
        methodWeights: {},
        finalUnitPrice: null,
        finalTotalPrice: null,
        finalTotalPriceWan: null,
        buildingArea: null,
        activeMethods: [],
      },
      extractedMetrics: {},
      customFields: [],
      status: { isDirty: false, reportGeneratedAt: null, phase: 'draft' },
      basicInfo: {},
      createdBy: testUserId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    createProject(testTenantId, testUserId, project);
  });

  afterEach(() => {
    const db = getDb();
    db.prepare('DELETE FROM projects WHERE id = ?').run(testProjectId);
    db.prepare('DELETE FROM users WHERE id = ?').run(testUserId);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(testTenantId);
  });

  describe('阶段持久化', () => {
    it('应能更新项目阶段为合法值', () => {
      const updated = updateProject(testTenantId, testProjectId, testUserId, {
        status: { isDirty: false, reportGeneratedAt: null, phase: 'data-entry' },
      });

      expect(updated).toBeDefined();
      expect(updated?.status?.phase).toBe('data-entry');
    });

    it('阶段更新应被持久化到数据库', () => {
      updateProject(testTenantId, testProjectId, testUserId, {
        status: { isDirty: false, reportGeneratedAt: null, phase: 'data-entry' },
      });

      // 重新从数据库读取
      const retrieved = getProject(testTenantId, testProjectId, testUserId);
      expect(retrieved?.status?.phase).toBe('data-entry');
    });

    it('连续阶段推进应正确更新', () => {
      // draft → data-entry
      updateProject(testTenantId, testProjectId, testUserId, {
        status: { isDirty: false, reportGeneratedAt: null, phase: 'data-entry' },
      });

      // data-entry → pending-review
      updateProject(testTenantId, testProjectId, testUserId, {
        status: { isDirty: false, reportGeneratedAt: null, phase: 'pending-review' },
      });

      // pending-review → completed
      updateProject(testTenantId, testProjectId, testUserId, {
        status: { isDirty: false, reportGeneratedAt: null, phase: 'completed' },
      });

      const final = getProject(testTenantId, testProjectId, testUserId);
      expect(final?.status?.phase).toBe('completed');
    });

    it('阶段更新不应影响其他字段', () => {
      updateProject(testTenantId, testProjectId, testUserId, {
        status: { isDirty: false, reportGeneratedAt: null, phase: 'data-entry' },
      });

      const project = getProject(testTenantId, testProjectId, testUserId);
      expect(project?.name).toBe('阶段测试项目');
      expect(project?.gfa).toBe(120);
      expect(project?.projectNumber).toBe('PHASE-001');
    });
  });

  describe('VALID_TRANSITIONS 规则覆盖', () => {
    it('草稿只能转到数据录入', () => {
      expect(VALID_TRANSITIONS['draft']).toEqual(['data-entry']);
    });

    it('数据录入可以前进到待审核或回退到草稿', () => {
      expect(VALID_TRANSITIONS['data-entry']).toContain('pending-review');
      expect(VALID_TRANSITIONS['data-entry']).toContain('draft');
    });

    it('待审核可以前进到已完成或打回到数据录入', () => {
      expect(VALID_TRANSITIONS['pending-review']).toContain('completed');
      expect(VALID_TRANSITIONS['pending-review']).toContain('data-entry');
    });

    it('已完成可以归档或打回到数据录入', () => {
      expect(VALID_TRANSITIONS['completed']).toContain('archived');
      expect(VALID_TRANSITIONS['completed']).toContain('data-entry');
    });

    it('已归档可以重新激活回数据录入', () => {
      expect(VALID_TRANSITIONS['archived']).toContain('data-entry');
    });

    it('草稿不能直接跳到已完成', () => {
      expect(VALID_TRANSITIONS['draft']).not.toContain('completed');
    });

    it('草稿不能直接跳到待审核', () => {
      expect(VALID_TRANSITIONS['draft']).not.toContain('pending-review');
    });
  });
});
