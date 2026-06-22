import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getDb } from '@/lib/db/index';
import {
  createProject,
  getProject,
  listProjects,
  updateProject,
  deleteProject,
  type ServerProject,
} from '../project-repo';

describe('Project Repository', () => {
  const testTenantId = 'test-tenant-123';
  const testUserId = 'test-user-456';
  let testProjectId: string;

  beforeEach(() => {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(
      'INSERT OR IGNORE INTO tenants (id, name, created_at) VALUES (?, ?, ?)',
    ).run(testTenantId, 'Project Repo Test Tenant', now);
    db.prepare(
      `INSERT OR IGNORE INTO users (id, username, password_hash, role, tenant_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(testUserId, 'project-repo-test-user', 'test-password-hash', 'valuer', testTenantId, now);

    // Create a test project
    const project: ServerProject = {
      id: 'test-project-001',
      tenantId: testTenantId,
      userId: testUserId,
      name: 'Test Project',
      projectNumber: 'PRJ-001',
      projectType: 'real-estate',
      valuationDate: '2026-03-04',
      propertyType: 'residential',
      gfa: 1000,
      address: 'Test Address',
      valuationMethods: ['sales-comp'],
      salesAnchors: {},
      salesResult: { unitPrice: null, totalValue: null },
      extractedMetrics: {},
      customFields: [],
      status: { isDirty: false, reportGeneratedAt: null },
      basicInfo: {},
      createdBy: testUserId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    createProject(testTenantId, testUserId, project);
    testProjectId = project.id;
  });

  afterEach(() => {
    // Clean up test data
    const db = getDb();
    db.prepare('DELETE FROM projects WHERE tenant_id = ?').run(testTenantId);
    db.prepare('DELETE FROM users WHERE id = ?').run(testUserId);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(testTenantId);
  });

  describe('createProject', () => {
    it('should create a new project', () => {
      const newProject: ServerProject = {
        id: 'test-project-002',
        tenantId: testTenantId,
      userId: testUserId,
        name: 'New Test Project',
        projectNumber: 'PRJ-002',
        projectType: 'real-estate',
        valuationDate: '2026-03-05',
        propertyType: 'commercial',
        gfa: 2000,
        address: 'New Test Address',
        valuationMethods: ['cost'],
        salesAnchors: {},
        salesResult: { unitPrice: null, totalValue: null },
        extractedMetrics: {},
        customFields: [],
        status: { isDirty: false, reportGeneratedAt: null },
        basicInfo: {},
        createdBy: testUserId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      createProject(testTenantId, testUserId, newProject);
      const retrieved = getProject(testTenantId, newProject.id, testUserId);

      expect(retrieved).toBeDefined();
      expect(retrieved?.name).toBe('New Test Project');
      expect(retrieved?.projectNumber).toBe('PRJ-002');
    });
  });

  describe('getProject', () => {
    it('should retrieve an existing project', () => {
      const project = getProject(testTenantId, testProjectId, testUserId);

      expect(project).toBeDefined();
      expect(project?.id).toBe(testProjectId);
      expect(project?.name).toBe('Test Project');
      expect(project?.tenantId).toBe(testTenantId);
    });

    it('should return null for non-existent project', () => {
      const project = getProject(testTenantId, 'non-existent-id', testUserId);
      expect(project).toBeNull();
    });

    it('should enforce tenant isolation', () => {
      const project = getProject('different-tenant', testProjectId, testUserId);
      expect(project).toBeNull();
    });
  });

  describe('listProjects', () => {
    it('should list all projects for a tenant', () => {
      const { projects } = listProjects(testTenantId, testUserId);

      expect(projects).toBeDefined();
      expect(projects.length).toBeGreaterThan(0);
      expect(projects[0].tenantId).toBe(testTenantId);
    });

    it('should return empty array for tenant with no projects', () => {
      const { projects } = listProjects('empty-tenant', testUserId);
      expect(projects).toEqual([]);
    });

    it('should enforce tenant isolation', () => {
      // Create tenant and user for other tenant first
      const db = getDb();

      // Create other tenant
      const existingOtherTenant = db.prepare('SELECT id FROM tenants WHERE id = ?').get('other-tenant');
      if (!existingOtherTenant) {
        db.prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(
          'other-tenant',
          'Other Tenant',
          new Date().toISOString()
        );
      }

      // Create other user
      const existingOtherUser = db.prepare('SELECT id FROM users WHERE id = ?').get('other-user');
      if (!existingOtherUser) {
        db.prepare('INSERT INTO users (id, tenant_id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
          'other-user',
          'other-tenant',
          'otheruser',
          'dummy-hash',
          'valuer',
          new Date().toISOString()
        );
      }

      // Create project for different tenant
      const otherProject: ServerProject = {
        id: 'other-project-001',
        tenantId: 'other-tenant',
        userId: 'other-user',
        name: 'Other Project',
        projectNumber: 'OTHER-001',
        projectType: 'real-estate',
        valuationDate: '2026-03-04',
        propertyType: 'residential',
        gfa: 500,
        address: 'Other Address',
        valuationMethods: ['sales-comp'],
        salesAnchors: {},
        salesResult: { unitPrice: null, totalValue: null },
        extractedMetrics: {},
        customFields: [],
        status: { isDirty: false, reportGeneratedAt: null },
        basicInfo: {},
        createdBy: 'other-user',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      createProject('other-tenant', 'other-user', otherProject);

      const { projects } = listProjects(testTenantId, testUserId);
      expect(projects.every(p => p.tenantId === testTenantId)).toBe(true);

      // Cleanup
      db.prepare('DELETE FROM projects WHERE tenant_id = ?').run('other-tenant');
      db.prepare('DELETE FROM users WHERE id = ?').run('other-user');
      db.prepare('DELETE FROM tenants WHERE id = ?').run('other-tenant');
    });
  });

  describe('updateProject', () => {
    it('should update project fields', () => {
      const updated = updateProject(testTenantId, testProjectId, testUserId, {
        name: 'Updated Project Name',
        gfa: 1500,
      });

      expect(updated).toBeDefined();
      expect(updated?.name).toBe('Updated Project Name');
      expect(updated?.gfa).toBe(1500);
      expect(updated?.projectNumber).toBe('PRJ-001'); // unchanged
    });

    it('should return null for non-existent project', () => {
      const updated = updateProject(testTenantId, 'non-existent', testUserId, { name: 'Test' });
      expect(updated).toBeNull();
    });

    it('should enforce tenant isolation', () => {
      const updated = updateProject('different-tenant', testProjectId, testUserId, { name: 'Hacked' });
      expect(updated).toBeNull();

      // Verify original unchanged
      const original = getProject(testTenantId, testProjectId, testUserId);
      expect(original?.name).toBe('Test Project');
    });
  });

  describe('deleteProject', () => {
    it('should delete a project', () => {
      const success = deleteProject(testTenantId, testProjectId, testUserId);
      expect(success).toBe(true);

      const deleted = getProject(testTenantId, testProjectId, testUserId);
      expect(deleted).toBeNull();
    });

    it('should delete related sheets and snapshots with the project', () => {
      const db = getDb();
      db.prepare(
        `INSERT INTO sheets (tenant_id, project_id, method, data, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(testTenantId, testProjectId, 'sales-comp', '[]', new Date().toISOString());
      db.prepare(
        `INSERT INTO snapshots (snapshot_id, project_id, project_name, created_at, extracted_metrics)
         VALUES (?, ?, ?, ?, ?)`,
      ).run('snapshot-delete-test-001', testProjectId, 'Test Project', new Date().toISOString(), '{}');

      const success = deleteProject(testTenantId, testProjectId, testUserId);
      expect(success).toBe(true);

      const sheetCount = db.prepare(
        'SELECT COUNT(*) as count FROM sheets WHERE tenant_id = ? AND project_id = ?',
      ).get(testTenantId, testProjectId) as { count: number };
      const snapshotCount = db.prepare(
        'SELECT COUNT(*) as count FROM snapshots WHERE project_id = ?',
      ).get(testProjectId) as { count: number };

      expect(sheetCount.count).toBe(0);
      expect(snapshotCount.count).toBe(0);
    });

    it('should return false for non-existent project', () => {
      const success = deleteProject(testTenantId, 'non-existent', testUserId);
      expect(success).toBe(false);
    });

    it('should enforce tenant isolation', () => {
      const success = deleteProject('different-tenant', testProjectId, testUserId);
      expect(success).toBe(false);

      // Verify project still exists
      const project = getProject(testTenantId, testProjectId, testUserId);
      expect(project).toBeDefined();
    });
  });
});
