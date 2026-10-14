/**
 * SQLite 存储 — 用户与会话
 *
 * 所有读写通过 better-sqlite3 prepared statements。
 */

import { getDb } from '@/lib/db/index';
import { displayInstitutionName, normalizeInstitutionName } from '@/lib/institution-name';
import { ensureUserOrganizationDefaults, setUserBusinessRoles } from '@/lib/organization-store';

// ============================================================
// 类型定义
// ============================================================

export type UserRole = 'admin' | 'manager' | 'reviewer' | 'valuer';

export interface UserRecord {
    id: string;
    username: string;
    displayName: string;
    passwordHash: string;
    role: UserRole;
    tenantId: string;
    createdAt: string;
}

export interface SessionRecord {
    tokenHash: string;
    userId: string;
    expiresAt: string;
}

interface UserRow {
    id: string;
    username: string;
    display_name: string | null;
    password_hash: string;
    role: string;
    tenant_id: string;
    created_at: string;
}

// ============================================================
// 用户操作
// ============================================================

export function readUsers(): UserRecord[] {
    const db = getDb();
    const rows = db.prepare('SELECT * FROM users').all() as UserRow[];
    return rows.map(mapUserRow);
}

export function findUserByUsername(username: string): UserRecord | undefined {
    const db = getDb();
    const normalized = username.toLowerCase();
    const row = db.prepare('SELECT * FROM users WHERE username = ?').get(normalized) as UserRow | undefined;
    if (!row) return undefined;
    return mapUserRow(row);
}

export function findUserById(userId: string): UserRecord | undefined {
    const db = getDb();
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
    if (!row) return undefined;
    return mapUserRow(row);
}

export function createUser(user: UserRecord): void {
    const db = getDb();
    db.prepare(
        `INSERT INTO users (id, username, display_name, password_hash, role, tenant_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(user.id, user.username, user.displayName, user.passwordHash, user.role, user.tenantId, user.createdAt);
    ensureUserOrganizationDefaults({
        tenantId: user.tenantId,
        userId: user.id,
        legacyRole: user.role,
        now: user.createdAt,
    });
}

function mapUserRow(row: UserRow): UserRecord {
    return {
        id: row.id,
        username: row.username,
        displayName: row.display_name || row.username,
        passwordHash: row.password_hash,
        role: row.role as UserRole,
        tenantId: row.tenant_id,
        createdAt: row.created_at,
    };
}

export function createUserForInstitution(input: Omit<UserRecord, 'role' | 'tenantId'> & {
    tenantId: string;
    institutionName: string;
}): UserRecord {
    const db = getDb();
    const institutionName = displayInstitutionName(input.institutionName);
    const normalizedName = normalizeInstitutionName(institutionName);
    const register = db.transaction(() => {
        let tenant = db.prepare(
            'SELECT id FROM tenants WHERE normalized_name = ?',
        ).get(normalizedName) as { id: string } | undefined;
        if (!tenant) {
            db.prepare(
                `INSERT OR IGNORE INTO tenants (id, name, normalized_name, created_at)
                 VALUES (?, ?, ?, ?)`,
            ).run(input.tenantId, institutionName, normalizedName, input.createdAt);
            tenant = db.prepare(
                'SELECT id FROM tenants WHERE normalized_name = ?',
            ).get(normalizedName) as { id: string } | undefined;
        }
        if (!tenant) throw new Error('机构创建失败');

        const memberCount = (db.prepare(
            'SELECT COUNT(*) AS count FROM users WHERE tenant_id = ?',
        ).get(tenant.id) as { count: number }).count;
        const user: UserRecord = {
            id: input.id,
            username: input.username,
            displayName: input.displayName,
            passwordHash: input.passwordHash,
            role: memberCount === 0 ? 'admin' : 'valuer',
            tenantId: tenant.id,
            createdAt: input.createdAt,
        };
        createUser(user);
        return user;
    });
    return register.immediate();
}

export function updateUserPassword(userId: string, newPasswordHash: string): boolean {
    const db = getDb();
    const result = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newPasswordHash, userId);
    return result.changes > 0;
}

export function updateUserPasswordAndRevokeSessions(
    userId: string,
    newPasswordHash: string,
): boolean {
    const db = getDb();
    const update = db.transaction(() => {
        const result = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
            .run(newPasswordHash, userId);
        if (result.changes !== 1) return false;
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
        return true;
    });
    return update.immediate();
}

export function updateUserRole(userId: string, role: UserRole): boolean {
    const db = getDb();
    const user = findUserById(userId);
    if (!user) return false;
    const result = db.transaction(() => {
        const updated = db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, userId);
        if (updated.changes !== 1) return false;
        setUserBusinessRoles({
            tenantId: user.tenantId,
            userId,
            roles: [role === 'manager' ? 'final_reviewer' : role === 'reviewer' ? 'reviewer' : 'valuer'],
        });
        return true;
    })();
    return result;
}

export function updateUserDisplayName(userId: string, displayName: string): boolean {
    const db = getDb();
    const result = db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, userId);
    return result.changes > 0;
}

export function resetInstitutionUserPassword(input: {
    tenantId: string;
    currentAdminId: string;
    targetUserId: string;
    newPasswordHash: string;
}): UserRecord {
    if (input.currentAdminId === input.targetUserId) throw new Error('请在安全设置中修改自己的密码');
    const db = getDb();
    const reset = db.transaction(() => {
        const current = findUserById(input.currentAdminId);
        const target = findUserById(input.targetUserId);
        if (!current || current.tenantId !== input.tenantId || current.role !== 'admin') {
            throw new Error('当前用户不是机构管理员');
        }
        if (!target || target.tenantId !== input.tenantId) throw new Error('目标用户不存在');

        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
            .run(input.newPasswordHash, target.id);
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
        return findUserById(target.id)!;
    });
    return reset.immediate();
}

export function transferInstitutionAdmin(input: {
    tenantId: string;
    currentAdminId: string;
    targetUserId: string;
}): { previousAdmin: UserRecord; nextAdmin: UserRecord } {
    if (input.currentAdminId === input.targetUserId) throw new Error('不能将管理员转让给自己');
    const db = getDb();
    const transfer = db.transaction(() => {
        const current = findUserById(input.currentAdminId);
        const target = findUserById(input.targetUserId);
        if (!current || current.tenantId !== input.tenantId || current.role !== 'admin') {
            throw new Error('当前用户不是机构管理员');
        }
        if (!target || target.tenantId !== input.tenantId) throw new Error('目标用户不存在');

        db.prepare('UPDATE users SET role = ? WHERE id = ?').run('admin', target.id);
        db.prepare('UPDATE users SET role = ? WHERE id = ?').run('valuer', current.id);
        setUserBusinessRoles({
            tenantId: input.tenantId,
            userId: current.id,
            roles: ['valuer'],
        });
        return {
            previousAdmin: findUserById(current.id)!,
            nextAdmin: findUserById(target.id)!,
        };
    });
    return transfer.immediate();
}

// ============================================================
// 会话操作
// ============================================================

export function readSessions(): SessionRecord[] {
    const db = getDb();
    const rows = db.prepare('SELECT * FROM sessions').all() as any[];
    return rows.map(r => ({
        tokenHash: r.token_hash,
        userId: r.user_id,
        expiresAt: r.expires_at,
    }));
}

export function createSession(session: SessionRecord): void {
    const db = getDb();
    // 清理过期会话
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
    db.prepare(
        `INSERT OR REPLACE INTO sessions (token_hash, user_id, expires_at)
         VALUES (?, ?, ?)`
    ).run(session.tokenHash, session.userId, session.expiresAt);
}

export function findSession(tokenHash: string): SessionRecord | undefined {
    const db = getDb();
    const now = new Date().toISOString();
    const row = db.prepare(
        'SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?'
    ).get(tokenHash, now) as any;
    if (!row) return undefined;
    return {
        tokenHash: row.token_hash,
        userId: row.user_id,
        expiresAt: row.expires_at,
    };
}

export function deleteSession(tokenHash: string): void {
    const db = getDb();
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

// ============================================================
// 迁移兼容（no-op，数据已在 SQLite 中）
// ============================================================

export function migrateUsersLegacyFields(): { migrated: number } {
    return { migrated: 0 };
}
