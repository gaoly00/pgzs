import { randomUUID } from 'crypto';
import { afterEach, describe, expect, it } from 'vitest';

import { createUser, type UserRole } from '@/lib/auth/store';
import { getDb } from '@/lib/db/index';
import {
  assignUserOrganizationUnit,
  createOrganizationUnit,
  setUserBusinessRoles,
} from '@/lib/organization-store';
import {
  createProject,
  getProject,
  getProjectForReadAccess,
  listProjects,
  updateProject,
  type ServerProject,
} from '@/lib/repositories/project-repo';
import {
  assertProjectWorkflowAccess,
  createSubmissionPackage,
  listWorkflowAssignees,
  listWorkflowReviewTasks,
} from '@/lib/repositories/project-workflow-repo';
import { canViewProjectCommercial } from '@/lib/repositories/commercial-repo';
import { createSolutionVersion, publishSolutionVersion } from '@/lib/repositories/solution-version-repo';

function createAcceptanceProject(tenantId: string, userId: string, id: string): ServerProject {
  const now = new Date().toISOString();
  return {
    id,
    tenantId,
    userId,
    name: '组织权限业务验收项目',
    projectNumber: 'ORG-ACCEPT-001',
    projectType: 'market-value',
    valuationDate: '2026-08-22',
    propertyType: '住宅',
    gfa: null,
    address: '验收测试地址',
    valuationMethods: [],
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
    status: { isDirty: false, reportGeneratedAt: null },
    basicInfo: {},
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
  };
}

describe('organization business acceptance scenario', () => {
  const suffix = randomUUID();
  const tenantId = `acceptance-tenant-${suffix}`;
  const ids = {
    admin: `acceptance-admin-${suffix}`,
    departmentManager: `acceptance-manager-${suffix}`,
    operator: `acceptance-operator-${suffix}`,
    reviewer: `acceptance-reviewer-${suffix}`,
    reviewerPeer: `acceptance-reviewer-peer-${suffix}`,
    outsideReviewer: `acceptance-outside-reviewer-${suffix}`,
    finalReviewer: `acceptance-final-${suffix}`,
    finalReviewerPeer: `acceptance-final-peer-${suffix}`,
    institutionViewer: `acceptance-viewer-${suffix}`,
    unrelatedUser: `acceptance-outsider-${suffix}`,
    transferManager: `acceptance-transfer-manager-${suffix}`,
    project: `acceptance-project-${suffix}`,
    outsideProject: `acceptance-outside-project-${suffix}`,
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
    db.prepare('DELETE FROM workflow_events WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM submission_packages WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM project_solution_bindings WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM solution_versions WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM projects WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM user_business_roles WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM user_organization_memberships WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM organization_units WHERE tenant_id = ? AND parent_id IS NOT NULL').run(tenantId);
    db.prepare('DELETE FROM organization_units WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM users WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(tenantId);
  });

  it('enforces the organization, ownership, and assigned-review boundaries in one institution', () => {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)')
      .run(tenantId, '组织权限业务验收机构', now);

    createMember(ids.admin, 'admin', '机构管理员');
    createMember(ids.departmentManager, 'valuer', '评估部负责人');
    createMember(ids.operator, 'valuer', '项目作业人');
    createMember(ids.reviewer, 'reviewer', '复审人员');
    createMember(ids.reviewerPeer, 'reviewer', '复审人员乙');
    createMember(ids.outsideReviewer, 'reviewer', '外部门复审人员');
    createMember(ids.finalReviewer, 'manager', '终审人员');
    createMember(ids.finalReviewerPeer, 'manager', '终审人员乙');
    createMember(ids.institutionViewer, 'valuer', '机构查看者');
    createMember(ids.unrelatedUser, 'valuer', '无关人员');
    createMember(ids.transferManager, 'valuer', '调入部门负责人');

    setUserBusinessRoles({ tenantId, userId: ids.reviewer, roles: ['reviewer'] });
    setUserBusinessRoles({ tenantId, userId: ids.reviewerPeer, roles: ['reviewer'] });
    setUserBusinessRoles({ tenantId, userId: ids.outsideReviewer, roles: ['reviewer'] });
    setUserBusinessRoles({ tenantId, userId: ids.finalReviewer, roles: ['final_reviewer'] });
    setUserBusinessRoles({ tenantId, userId: ids.finalReviewerPeer, roles: ['final_reviewer'] });
    setUserBusinessRoles({ tenantId, userId: ids.institutionViewer, roles: ['institution_viewer'] });

    const department = createOrganizationUnit({
      tenantId,
      name: '房地产评估部',
      managerUserId: ids.departmentManager,
    });
    const projectTeam = createOrganizationUnit({
      tenantId,
      name: '第一项目组',
      parentId: department.id,
    });
    assignUserOrganizationUnit({ tenantId, userId: ids.reviewer, organizationUnitId: department.id });
    const transferDepartment = createOrganizationUnit({
      tenantId,
      name: '咨询项目组',
      parentId: department.id,
      managerUserId: ids.transferManager,
    });
    const outsideDepartment = createOrganizationUnit({
      tenantId,
      name: '独立咨询部',
    });
    assignUserOrganizationUnit({ tenantId, userId: ids.operator, organizationUnitId: projectTeam.id });
    assignUserOrganizationUnit({ tenantId, userId: ids.reviewerPeer, organizationUnitId: department.id });
    assignUserOrganizationUnit({ tenantId, userId: ids.outsideReviewer, organizationUnitId: outsideDepartment.id });
    assignUserOrganizationUnit({ tenantId, userId: ids.unrelatedUser, organizationUnitId: outsideDepartment.id });

    createProject(tenantId, ids.operator, createAcceptanceProject(tenantId, ids.operator, ids.project));
    createProject(tenantId, ids.unrelatedUser, createAcceptanceProject(tenantId, ids.unrelatedUser, ids.outsideProject));
    const created = getProject(tenantId, ids.project, ids.operator)!;
    expect(created.organizationUnitId).toBe(projectTeam.id);

    expect(listProjects(tenantId, ids.operator, 1, 20, 'valuer').projects.map((project) => project.id)).toContain(ids.project);
    expect(listProjects(tenantId, ids.departmentManager, 1, 20, 'valuer').projects.map((project) => project.id)).toContain(ids.project);
    expect(listProjects(tenantId, ids.institutionViewer, 1, 20, 'valuer').projects.map((project) => project.id)).toContain(ids.project);
    expect(listProjects(tenantId, ids.reviewer, 1, 20, 'reviewer').projects.map((project) => project.id)).toContain(ids.project);
    expect(listProjects(tenantId, ids.reviewer, 1, 20, 'reviewer').projects.map((project) => project.id)).not.toContain(ids.outsideProject);
    expect(getProjectForReadAccess(tenantId, ids.project, ids.unrelatedUser, 'valuer')).toBeNull();
    expect(getProjectForReadAccess(tenantId, ids.outsideProject, ids.reviewer, 'reviewer')).toBeNull();
    expect(getProjectForReadAccess(tenantId, ids.project, ids.finalReviewer, 'manager')?.id).toBe(ids.project);
    expect(getProjectForReadAccess(tenantId, ids.outsideProject, ids.finalReviewer, 'manager')?.id).toBe(ids.outsideProject);
    expect(canViewProjectCommercial({ tenantId, projectId: ids.project, userId: ids.finalReviewer, role: 'manager' })).toBe(false);

    expect(updateProject(tenantId, ids.project, ids.departmentManager, { name: '越权修改' })).toBeNull();
    expect(updateProject(tenantId, ids.project, ids.institutionViewer, { name: '越权修改' })).toBeNull();
    expect(() => assertProjectWorkflowAccess({
      tenantId, projectId: ids.project, userId: ids.departmentManager, role: 'valuer', access: 'operate',
    })).toThrow();

    const solutionDraft = createSolutionVersion(tenantId, {
      name: '组织权限验收方案',
      createdBy: ids.admin,
    });
    const solution = publishSolutionVersion(tenantId, solutionDraft.id, ids.admin, {
      excel: { fileName: 'acceptance.xlsx', storagePath: 'acceptance/solution.xlsx', sha256: 'acceptance-excel', size: 10 },
      word: { fileName: 'acceptance.docx', storagePath: 'acceptance/solution.docx', sha256: 'acceptance-word', size: 10 },
      contract: { version: 1 },
      preflightRules: [],
    });
    db.prepare(
      `INSERT INTO project_solution_bindings (
        tenant_id, project_id, solution_version_id, content_selection, method_profile_id,
        method_selection, method_reason, workflow_state, bound_by, bound_at, updated_at
       ) VALUES (?, ?, ?, '[]', NULL, '[]', NULL, 'working', ?, ?, ?)`,
    ).run(tenantId, ids.project, solution.id, ids.operator, now, now);

    createSubmissionPackage({
      tenantId,
      projectId: ids.project,
      stage: 'review',
      actorId: ids.operator,
      actorRole: 'valuer',
      assigneeId: ids.reviewer,
      solutionVersionId: solution.id,
      contentVersionIds: [],
      calculationHash: 'acceptance-calculation-review',
      reportHash: 'acceptance-report-review',
      packagePath: 'acceptance/review',
      extraction: {},
      preflight: { ok: true },
    });

    expect(getProjectForReadAccess(tenantId, ids.project, ids.reviewer, 'reviewer')?.id).toBe(ids.project);
    expect(listWorkflowAssignees(tenantId, 'review', ids.project).map((assignee) => assignee.id))
      .toEqual(expect.arrayContaining([ids.reviewer, ids.reviewerPeer]));
    expect(listWorkflowAssignees(tenantId, 'review', ids.project).map((assignee) => assignee.id))
      .not.toContain(ids.outsideReviewer);
    expect(() => createSubmissionPackage({
      tenantId,
      projectId: ids.project,
      stage: 'review',
      actorId: ids.operator,
      actorRole: 'valuer',
      assigneeId: ids.outsideReviewer,
      solutionVersionId: solution.id,
      contentVersionIds: [],
      calculationHash: 'outside-reviewer-calculation',
      reportHash: 'outside-reviewer-report',
      packagePath: 'acceptance/outside-reviewer',
      extraction: {},
      preflight: { ok: true },
    })).toThrow('项目所属部门范围内');
    expect(listWorkflowReviewTasks({ tenantId, userId: ids.reviewer, role: 'reviewer' })).toEqual([
      expect.objectContaining({ projectId: ids.project, stage: 'review', assigneeId: ids.reviewer }),
    ]);
    expect(() => assertProjectWorkflowAccess({
      tenantId, projectId: ids.project, userId: ids.reviewer, role: 'reviewer', access: 'review',
    })).not.toThrow();
    expect(() => assertProjectWorkflowAccess({
      tenantId, projectId: ids.project, userId: ids.reviewerPeer, role: 'reviewer', access: 'review',
    })).toThrow();
    expect(() => assertProjectWorkflowAccess({
      tenantId, projectId: ids.project, userId: ids.reviewer, role: 'reviewer', access: 'operate',
    })).toThrow();

    createSubmissionPackage({
      tenantId,
      projectId: ids.project,
      stage: 'final_review',
      actorId: ids.operator,
      actorRole: 'valuer',
      assigneeId: ids.finalReviewer,
      solutionVersionId: solution.id,
      contentVersionIds: [],
      calculationHash: 'acceptance-calculation-final',
      reportHash: 'acceptance-report-final',
      packagePath: 'acceptance/final-review',
      extraction: {},
      preflight: { ok: true },
    });
    expect(() => assertProjectWorkflowAccess({
      tenantId, projectId: ids.project, userId: ids.finalReviewer, role: 'manager', access: 'final_review',
    })).not.toThrow();
    expect(() => assertProjectWorkflowAccess({
      tenantId, projectId: ids.project, userId: ids.finalReviewerPeer, role: 'manager', access: 'final_review',
    })).toThrow();

    assignUserOrganizationUnit({ tenantId, userId: ids.operator, organizationUnitId: transferDepartment.id });
    expect(getProject(tenantId, ids.project, ids.operator)?.organizationUnitId).toBe(projectTeam.id);
    expect(getProjectForReadAccess(tenantId, ids.project, ids.transferManager, 'valuer')).toBeNull();
    expect(getProjectForReadAccess(tenantId, ids.project, ids.departmentManager, 'valuer')?.id).toBe(ids.project);
  });
});
