import { randomUUID } from 'crypto';
import { afterEach, describe, expect, it } from 'vitest';

import { createUser } from '@/lib/auth/store';
import { getDb } from '@/lib/db/index';
import {
  assignUserOrganizationUnit,
  createOrganizationUnit,
  getManagedOrganizationUnitIds,
  getUserBusinessRoles,
  setUserBusinessRoles,
} from '@/lib/organization-store';
import { createProject, getProjectForReadAccess, listProjects, type ServerProject } from '@/lib/repositories/project-repo';

function project(tenantId: string, userId: string, id: string): ServerProject {
  const now = new Date().toISOString();
  return {
    id,
    tenantId,
    userId,
    name: '组织权限测试项目',
    projectType: 'market-value',
    valuationDate: '2026-08-22',
    propertyType: '住宅',
    gfa: null,
    address: '',
    valuationMethods: [],
    salesAnchors: {},
    salesResult: { unitPrice: null, totalValue: null },
    valuationConclusion: { methodWeights: {}, finalUnitPrice: null, finalTotalPrice: null, finalTotalPriceWan: null, buildingArea: null, activeMethods: [] },
    extractedMetrics: {},
    customFields: [],
    status: { isDirty: false, reportGeneratedAt: null },
    basicInfo: {},
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
  };
}

describe('institution organization and project access', () => {
  const tenantId = `organization-tenant-${randomUUID()}`;
  const managerId = `organization-manager-${randomUUID()}`;
  const ownerId = `organization-owner-${randomUUID()}`;
  const outsiderId = `organization-outsider-${randomUUID()}`;
  const projectId = `organization-project-${randomUUID()}`;

  afterEach(() => {
    const db = getDb();
    db.prepare('DELETE FROM projects WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM user_business_roles WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM user_organization_memberships WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM organization_units WHERE tenant_id = ? AND parent_id IS NOT NULL').run(tenantId);
    db.prepare('DELETE FROM organization_units WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM users WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(tenantId);
  });

  it('keeps organization configuration independent from standard business identities', () => {
    const now = new Date().toISOString();
    getDb().prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)')
      .run(tenantId, '组织权限测试机构', now);
    createUser({ id: managerId, username: managerId, displayName: '部门经理', passwordHash: 'hash', role: 'valuer', tenantId, createdAt: now });
    createUser({ id: ownerId, username: ownerId, displayName: '作业人员', passwordHash: 'hash', role: 'valuer', tenantId, createdAt: now });
    createUser({ id: outsiderId, username: outsiderId, displayName: '无关人员', passwordHash: 'hash', role: 'valuer', tenantId, createdAt: now });

    const root = createOrganizationUnit({ tenantId, name: '房地产评估部', managerUserId: managerId });
    const team = createOrganizationUnit({ tenantId, name: '第一项目组', parentId: root.id });
    assignUserOrganizationUnit({ tenantId, userId: ownerId, organizationUnitId: team.id });
    setUserBusinessRoles({ tenantId, userId: managerId, roles: ['reviewer'] });

    expect(getManagedOrganizationUnitIds(tenantId, managerId)).toEqual(expect.arrayContaining([root.id, team.id]));
    expect(getUserBusinessRoles(tenantId, managerId)).toEqual(['reviewer']);

    createProject(tenantId, ownerId, project(tenantId, ownerId, projectId));

    expect(getProjectForReadAccess(tenantId, projectId, managerId, 'valuer')?.id).toBe(projectId);
    expect(getProjectForReadAccess(tenantId, projectId, outsiderId, 'valuer')).toBeNull();
    expect(listProjects(tenantId, managerId, 1, 20, 'valuer').projects.map((item) => item.id)).toContain(projectId);
  });
});
