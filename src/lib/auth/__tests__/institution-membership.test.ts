import { randomUUID } from 'crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { getDb } from '@/lib/db/index';
import {
  createSession,
  createUserForInstitution,
  findSession,
  findUserById,
  resetInstitutionUserPassword,
  transferInstitutionAdmin,
} from '@/lib/auth/store';

const tenantIds: string[] = [];
const userIds: string[] = [];

function register(institutionName: string, username: string) {
  const user = createUserForInstitution({
    id: randomUUID(),
    username,
    displayName: `姓名 ${username}`,
    passwordHash: 'hash',
    tenantId: `tenant-${randomUUID()}`,
    institutionName,
    createdAt: new Date().toISOString(),
  });
  userIds.push(user.id);
  tenantIds.push(user.tenantId);
  return user;
}

afterAll(() => {
  const db = getDb();
  for (const userId of userIds) db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  for (const tenantId of new Set(tenantIds)) {
    db.prepare('DELETE FROM tenants WHERE id = ?').run(tenantId);
  }
});

describe('institution membership registration', () => {
  it('stores display names and falls back to username for legacy users', () => {
    const suffix = randomUUID().slice(0, 8);
    const user = register(`姓名测试${suffix}房地产评估有限公司`, `name-${suffix}`);
    expect(findUserById(user.id)?.displayName).toBe(`姓名 name-${suffix}`);

    getDb().prepare('UPDATE users SET display_name = NULL WHERE id = ?').run(user.id);
    expect(findUserById(user.id)?.displayName).toBe(user.username);
  });

  it('reuses a normalized institution and grants admin only to its first member', () => {
    const suffix = randomUUID().slice(0, 8);
    const first = register(`测试（北京）${suffix} 房地产评估有限公司`, `first-${suffix}`);
    const second = register(`测试(北京)${suffix}房地产评估有限公司`, `second-${suffix}`);

    expect(first.tenantId).toBe(second.tenantId);
    expect(first.role).toBe('admin');
    expect(second.role).toBe('valuer');
    const tenants = getDb().prepare(
      'SELECT COUNT(*) AS count FROM tenants WHERE normalized_name = ?',
    ).get(`测试(北京)${suffix}房地产评估有限公司`.toLocaleLowerCase('zh-CN')) as { count: number };
    expect(tenants.count).toBe(1);
  });

  it('transfers the institution administrator atomically', () => {
    const suffix = randomUUID().slice(0, 8);
    const first = register(`管理员转让测试${suffix}房地产评估有限公司`, `admin-${suffix}`);
    const second = register(`管理员转让测试${suffix}房地产评估有限公司`, `target-${suffix}`);

    transferInstitutionAdmin({
      tenantId: first.tenantId,
      currentAdminId: first.id,
      targetUserId: second.id,
    });

    expect(findUserById(first.id)?.role).toBe('valuer');
    expect(findUserById(second.id)?.role).toBe('admin');
    const adminCount = getDb().prepare(
      "SELECT COUNT(*) AS count FROM users WHERE tenant_id = ? AND role = 'admin'",
    ).get(first.tenantId) as { count: number };
    expect(adminCount.count).toBe(1);
  });

  it('lets an institution admin reset a member password and expires existing sessions', () => {
    const suffix = randomUUID().slice(0, 8);
    const admin = register(`密码重置测试${suffix}房地产评估有限公司`, `admin-${suffix}`);
    const member = register(`密码重置测试${suffix}房地产评估有限公司`, `member-${suffix}`);
    const tokenHash = `session-${randomUUID()}`;
    createSession({
      tokenHash,
      userId: member.id,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });

    resetInstitutionUserPassword({
      tenantId: admin.tenantId,
      currentAdminId: admin.id,
      targetUserId: member.id,
      newPasswordHash: 'new-hash',
    });

    expect(findUserById(member.id)?.passwordHash).toBe('new-hash');
    expect(findSession(tokenHash)).toBeUndefined();
  });
});
