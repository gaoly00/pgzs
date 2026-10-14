import { randomUUID } from 'crypto';

import { getDb } from '@/lib/db/index';

export const BUSINESS_ROLE_KEYS = [
  'valuer',
  'reviewer',
  'final_reviewer',
  'institution_viewer',
  'finance',
] as const;

export type BusinessRoleKey = typeof BUSINESS_ROLE_KEYS[number];

export interface OrganizationUnit {
  id: string;
  tenantId: string;
  name: string;
  parentId: string | null;
  managerUserId: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationMember {
  id: string;
  username: string;
  displayName: string;
  legacyRole: string;
  organizationUnitId: string;
  businessRoles: BusinessRoleKey[];
}

function defaultUnitId(tenantId: string): string {
  return `default:${tenantId}`;
}

function legacyBusinessRole(role: string): BusinessRoleKey {
  if (role === 'reviewer') return 'reviewer';
  if (role === 'manager') return 'final_reviewer';
  return 'valuer';
}

function rowToUnit(row: Record<string, unknown>): OrganizationUnit {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    name: String(row.name),
    parentId: typeof row.parent_id === 'string' ? row.parent_id : null,
    managerUserId: typeof row.manager_user_id === 'string' ? row.manager_user_id : null,
    isActive: Number(row.is_active) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function ensureTenantOrganizationDefaults(tenantId: string, now = new Date().toISOString()): void {
  const db = getDb();
  db.prepare(
    `INSERT OR IGNORE INTO organization_units
     (id, tenant_id, name, parent_id, manager_user_id, is_active, created_at, updated_at)
     VALUES (?, ?, '未分配部门', NULL, NULL, 1, ?, ?)`,
  ).run(defaultUnitId(tenantId), tenantId, now, now);
}

export function ensureUserOrganizationDefaults(input: {
  tenantId: string;
  userId: string;
  legacyRole: string;
  now?: string;
}): void {
  const now = input.now ?? new Date().toISOString();
  ensureTenantOrganizationDefaults(input.tenantId, now);
  const db = getDb();
  db.prepare(
    `INSERT OR IGNORE INTO user_organization_memberships
     (tenant_id, user_id, organization_unit_id, assigned_at)
     VALUES (?, ?, ?, ?)`,
  ).run(input.tenantId, input.userId, defaultUnitId(input.tenantId), now);
  db.prepare(
    `INSERT OR IGNORE INTO user_business_roles (tenant_id, user_id, role_key, assigned_at)
     VALUES (?, ?, ?, ?)`,
  ).run(input.tenantId, input.userId, legacyBusinessRole(input.legacyRole), now);
}

export function listOrganizationUnits(tenantId: string, includeInactive = false): OrganizationUnit[] {
  const rows = getDb().prepare(
    `SELECT * FROM organization_units
     WHERE tenant_id = ? ${includeInactive ? '' : 'AND is_active = 1'}
     ORDER BY name COLLATE NOCASE, id`,
  ).all(tenantId) as Array<Record<string, unknown>>;
  return rows.map(rowToUnit);
}

export function getOrganizationUnit(tenantId: string, unitId: string): OrganizationUnit | null {
  const row = getDb().prepare(
    'SELECT * FROM organization_units WHERE tenant_id = ? AND id = ?',
  ).get(tenantId, unitId) as Record<string, unknown> | undefined;
  return row ? rowToUnit(row) : null;
}

function assertTenantUser(tenantId: string, userId: string): void {
  const found = getDb().prepare(
    'SELECT 1 FROM users WHERE id = ? AND tenant_id = ?',
  ).get(userId, tenantId);
  if (!found) throw new Error('机构成员不存在');
}

function assertParent(tenantId: string, unitId: string, parentId: string | null): void {
  if (!parentId) return;
  if (parentId === unitId) throw new Error('部门不能设置为自己的上级部门');
  const parent = getOrganizationUnit(tenantId, parentId);
  if (!parent) throw new Error('上级部门不存在');
  let cursor: OrganizationUnit | null = parent;
  while (cursor) {
    if (cursor.id === unitId) throw new Error('部门层级不能形成循环');
    cursor = cursor.parentId ? getOrganizationUnit(tenantId, cursor.parentId) : null;
  }
}

export function createOrganizationUnit(input: {
  tenantId: string;
  name: string;
  parentId?: string | null;
  managerUserId?: string | null;
}): OrganizationUnit {
  const name = input.name.trim();
  if (!name) throw new Error('请输入部门名称');
  if (name.length > 80) throw new Error('部门名称不能超过 80 个字符');
  if (input.managerUserId) assertTenantUser(input.tenantId, input.managerUserId);
  const id = randomUUID();
  const parentId = input.parentId ?? null;
  assertParent(input.tenantId, id, parentId);
  const now = new Date().toISOString();
  getDb().prepare(
    `INSERT INTO organization_units
     (id, tenant_id, name, parent_id, manager_user_id, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run(id, input.tenantId, name, parentId, input.managerUserId ?? null, now, now);
  return getOrganizationUnit(input.tenantId, id)!;
}

export function updateOrganizationUnit(input: {
  tenantId: string;
  unitId: string;
  name?: string;
  parentId?: string | null;
  managerUserId?: string | null;
}): OrganizationUnit {
  const current = getOrganizationUnit(input.tenantId, input.unitId);
  if (!current) throw new Error('部门不存在');
  if (current.id === defaultUnitId(input.tenantId) && input.parentId !== undefined) {
    throw new Error('未分配部门不能调整层级');
  }
  const name = input.name === undefined ? current.name : input.name.trim();
  if (!name) throw new Error('请输入部门名称');
  const parentId = input.parentId === undefined ? current.parentId : input.parentId;
  const managerUserId = input.managerUserId === undefined ? current.managerUserId : input.managerUserId;
  if (managerUserId) assertTenantUser(input.tenantId, managerUserId);
  assertParent(input.tenantId, current.id, parentId);
  getDb().prepare(
    `UPDATE organization_units
     SET name = ?, parent_id = ?, manager_user_id = ?, updated_at = ?
     WHERE tenant_id = ? AND id = ?`,
  ).run(name, parentId, managerUserId, new Date().toISOString(), input.tenantId, current.id);
  return getOrganizationUnit(input.tenantId, current.id)!;
}

export function deactivateOrganizationUnit(tenantId: string, unitId: string): void {
  if (unitId === defaultUnitId(tenantId)) throw new Error('未分配部门不能停用');
  const db = getDb();
  const child = db.prepare(
    'SELECT 1 FROM organization_units WHERE tenant_id = ? AND parent_id = ? AND is_active = 1',
  ).get(tenantId, unitId);
  const member = db.prepare(
    'SELECT 1 FROM user_organization_memberships WHERE tenant_id = ? AND organization_unit_id = ?',
  ).get(tenantId, unitId);
  const project = db.prepare(
    'SELECT 1 FROM projects WHERE tenant_id = ? AND organization_unit_id = ?',
  ).get(tenantId, unitId);
  if (child || member || project) throw new Error('部门仍有下属部门、成员或历史项目，不能停用');
  const result = db.prepare(
    'UPDATE organization_units SET is_active = 0, updated_at = ? WHERE tenant_id = ? AND id = ?',
  ).run(new Date().toISOString(), tenantId, unitId);
  if (result.changes !== 1) throw new Error('部门不存在');
}

export function getUserOrganizationUnitId(tenantId: string, userId: string): string | null {
  const row = getDb().prepare(
    `SELECT organization_unit_id FROM user_organization_memberships
     WHERE tenant_id = ? AND user_id = ?`,
  ).get(tenantId, userId) as { organization_unit_id: string } | undefined;
  return row?.organization_unit_id ?? null;
}

export function getOrEnsureUserOrganizationUnitId(tenantId: string, userId: string): string | null {
  const existing = getUserOrganizationUnitId(tenantId, userId);
  if (existing) return existing;
  const user = getDb().prepare(
    'SELECT role FROM users WHERE id = ? AND tenant_id = ?',
  ).get(userId, tenantId) as { role: string } | undefined;
  if (!user) return null;
  ensureUserOrganizationDefaults({ tenantId, userId, legacyRole: user.role });
  return getUserOrganizationUnitId(tenantId, userId);
}

export function assignUserOrganizationUnit(input: {
  tenantId: string;
  userId: string;
  organizationUnitId: string;
}): void {
  assertTenantUser(input.tenantId, input.userId);
  const unit = getOrganizationUnit(input.tenantId, input.organizationUnitId);
  if (!unit || !unit.isActive) throw new Error('目标部门不存在或已停用');
  getDb().prepare(
    `INSERT INTO user_organization_memberships (tenant_id, user_id, organization_unit_id, assigned_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       tenant_id = excluded.tenant_id,
       organization_unit_id = excluded.organization_unit_id,
       assigned_at = excluded.assigned_at`,
  ).run(input.tenantId, input.userId, input.organizationUnitId, new Date().toISOString());
}

export function getUserBusinessRoles(tenantId: string, userId: string): BusinessRoleKey[] {
  const rows = getDb().prepare(
    `SELECT role_key FROM user_business_roles
     WHERE tenant_id = ? AND user_id = ? ORDER BY role_key`,
  ).all(tenantId, userId) as Array<{ role_key: BusinessRoleKey }>;
  if (rows.length > 0) return rows.map((row) => row.role_key);
  const legacy = getDb().prepare(
    'SELECT role FROM users WHERE tenant_id = ? AND id = ?',
  ).get(tenantId, userId) as { role: string } | undefined;
  return legacy ? [legacyBusinessRole(legacy.role)] : [];
}

export function hasBusinessRole(tenantId: string, userId: string, role: BusinessRoleKey): boolean {
  return getUserBusinessRoles(tenantId, userId).includes(role);
}

export function setUserBusinessRoles(input: {
  tenantId: string;
  userId: string;
  roles: BusinessRoleKey[];
}): void {
  assertTenantUser(input.tenantId, input.userId);
  const roles = [...new Set(input.roles)];
  if (roles.some((role) => !BUSINESS_ROLE_KEYS.includes(role))) throw new Error('业务身份无效');
  const now = new Date().toISOString();
  const db = getDb();
  db.transaction(() => {
    db.prepare('DELETE FROM user_business_roles WHERE tenant_id = ? AND user_id = ?')
      .run(input.tenantId, input.userId);
    const insert = db.prepare(
      `INSERT INTO user_business_roles (tenant_id, user_id, role_key, assigned_at)
       VALUES (?, ?, ?, ?)`,
    );
    for (const role of roles) insert.run(input.tenantId, input.userId, role, now);
  })();
}

export function getManagedOrganizationUnitIds(tenantId: string, userId: string): string[] {
  const units = listOrganizationUnits(tenantId);
  const managed = units.filter((unit) => unit.managerUserId === userId).map((unit) => unit.id);
  return getOrganizationUnitDescendants(units, managed);
}

export function getUserOrganizationUnitScope(tenantId: string, userId: string): string[] {
  const unitId = getOrEnsureUserOrganizationUnitId(tenantId, userId);
  if (!unitId) return [];
  return getOrganizationUnitDescendants(listOrganizationUnits(tenantId), [unitId]);
}

function getOrganizationUnitDescendants(units: OrganizationUnit[], roots: string[]): string[] {
  if (roots.length === 0) return [];
  const children = new Map<string, string[]>();
  for (const unit of units) {
    if (!unit.parentId) continue;
    children.set(unit.parentId, [...(children.get(unit.parentId) ?? []), unit.id]);
  }
  const visible = new Set(roots);
  const queue = [...roots];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const child of children.get(current) ?? []) {
      if (!visible.has(child)) {
        visible.add(child);
        queue.push(child);
      }
    }
  }
  return [...visible];
}

export function listOrganizationMembers(tenantId: string): OrganizationMember[] {
  const rows = getDb().prepare(
    `SELECT u.id, u.username, COALESCE(NULLIF(TRIM(u.display_name), ''), u.username) AS display_name,
            u.role, membership.organization_unit_id
     FROM users u
     JOIN user_organization_memberships membership
       ON membership.user_id = u.id AND membership.tenant_id = u.tenant_id
     WHERE u.tenant_id = ?
     ORDER BY u.username COLLATE NOCASE`,
  ).all(tenantId) as Array<{
    id: string;
    username: string;
    display_name: string;
    role: string;
    organization_unit_id: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    legacyRole: row.role,
    organizationUnitId: row.organization_unit_id,
    businessRoles: getUserBusinessRoles(tenantId, row.id),
  }));
}
