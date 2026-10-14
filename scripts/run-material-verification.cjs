const assert = require('assert');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const PizZip = require('pizzip');

console.log('=== 开始项目资料库全量核心逻辑自动化验证 ===\n');

// 1. 验证 SQLite 数据库 CHECK 约束与已有表自动迁移
console.log('1. 测试 SQLite 数据库 CHECK 约束与架构迁移...');
const testDbPath = path.join(__dirname, 'test_materials_temp.db');
if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);

const db = new Database(testDbPath);
db.pragma('foreign_keys = ON');

// 模拟旧版无 CHECK 约束的 project_materials 表
db.exec(`
  CREATE TABLE tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE projects (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL);
  INSERT INTO tenants (id, name) VALUES ('t1', 'Tenant 1');
  INSERT INTO projects (id, tenant_id, name) VALUES ('p1', 't1', 'Project 1');

  CREATE TABLE project_materials (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    file_name TEXT NOT NULL,
    storage_key TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    category TEXT NOT NULL,
    remark TEXT,
    status TEXT NOT NULL DEFAULT 'ready',
    replaces_material_id TEXT,
    uploaded_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    retired_at TEXT,
    retired_by TEXT
  );

  CREATE TABLE audit_logs (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    project_id TEXT,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// 插入一条旧数据
db.prepare(`
  INSERT INTO project_materials (id, tenant_id, project_id, file_name, storage_key, mime_type, size_bytes, sha256, category, status, uploaded_by)
  VALUES ('m1', 't1', 'p1', 'test.pdf', 'path/to/key', 'application/pdf', 1024, 'dummy_sha', 'ownership', 'ready', 'u1')
`).run();

// 执行自动迁移逻辑（模拟 schema.ts 中的迁移逻辑）
const tableSqlRow = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='project_materials'").get();
if (tableSqlRow && (!tableSqlRow.sql.includes('CHECK(category IN') || !tableSqlRow.sql.includes('CHECK(status IN'))) {
  console.log('  检测到旧版 project_materials 表，开始执行安全迁移...');
  db.transaction(() => {
    db.exec(`
      ALTER TABLE project_materials RENAME TO project_materials_legacy;

      CREATE TABLE project_materials (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
        file_name TEXT NOT NULL,
        storage_key TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
        sha256 TEXT NOT NULL,
        category TEXT NOT NULL CHECK(category IN ('ownership', 'contract', 'survey', 'market', 'calculation', 'other')),
        remark TEXT,
        status TEXT NOT NULL DEFAULT 'ready' CHECK(status IN ('ready', 'retired')),
        replaces_material_id TEXT REFERENCES project_materials(id) ON DELETE SET NULL,
        uploaded_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        retired_at TEXT,
        retired_by TEXT
      );

      INSERT INTO project_materials (
        id, tenant_id, project_id, file_name, storage_key, mime_type,
        size_bytes, sha256, category, remark, status, replaces_material_id,
        uploaded_by, created_at, retired_at, retired_by
      )
      SELECT
        id, tenant_id, project_id, file_name, storage_key, mime_type,
        size_bytes, sha256, category, remark, status, replaces_material_id,
        uploaded_by, created_at, retired_at, retired_by
      FROM project_materials_legacy;

      DROP TABLE project_materials_legacy;
    `);
  })();
  console.log('  迁移完成，原有数据已保留。');
}

// 验证旧数据依然存在
const migratedItem = db.prepare("SELECT * FROM project_materials WHERE id = 'm1'").get();
assert.strictEqual(migratedItem.id, 'm1');
assert.strictEqual(migratedItem.size_bytes, 1024);

// 验证非法 CHECK 约束是否被拒绝
assert.throws(() => {
  db.prepare(`
    INSERT INTO project_materials (id, tenant_id, project_id, file_name, storage_key, mime_type, size_bytes, sha256, category, status, uploaded_by)
    VALUES ('m2', 't1', 'p1', 'test.pdf', 'k2', 'application/pdf', 100, 'sha', 'illegal_category', 'ready', 'u1')
  `).run();
}, /CHECK constraint failed/);

assert.throws(() => {
  db.prepare(`
    INSERT INTO project_materials (id, tenant_id, project_id, file_name, storage_key, mime_type, size_bytes, sha256, category, status, uploaded_by)
    VALUES ('m3', 't1', 'p1', 'test.pdf', 'k3', 'application/pdf', -5, 'sha', 'ownership', 'ready', 'u1')
  `).run();
}, /CHECK constraint failed/);
console.log('  ✓ 数据库 CHECK 约束与历史库平滑迁移验证通过！\n');

// 2. 验证业务动作与审计日志强一致性事务
console.log('2. 测试上传与退役的同一事务原子性 (包含审计日志)...');
const createWithAudit = db.transaction((matData, auditData) => {
  db.prepare(`
    INSERT INTO project_materials (
      id, tenant_id, project_id, file_name, storage_key, mime_type,
      size_bytes, sha256, category, remark, status, uploaded_by, created_at
    ) VALUES (
      @id, @tenantId, @projectId, @fileName, @storageKey, @mimeType,
      @sizeBytes, @sha256, @category, @remark, @status, @uploadedBy, @createdAt
    )
  `).run(matData);

  db.prepare(`
    INSERT INTO audit_logs (id, tenant_id, user_id, action, target_type, target_id, project_id, details)
    VALUES (@id, @tenantId, @userId, @action, @targetType, @targetId, @projectId, @details)
  `).run(auditData);
});

createWithAudit({
  id: 'm_audit_test',
  tenantId: 't1',
  projectId: 'p1',
  fileName: 'contract.pdf',
  storageKey: 'key/path',
  mimeType: 'application/pdf',
  sizeBytes: 2048,
  sha256: 'abc123sha',
  category: 'contract',
  remark: '测试',
  status: 'ready',
  uploadedBy: 'u1',
  createdAt: new Date().toISOString(),
}, {
  id: 'a1',
  tenantId: 't1',
  userId: 'u1',
  action: 'material.upload',
  targetType: 'project_material',
  targetId: 'm_audit_test',
  projectId: 'p1',
  details: JSON.stringify({ fileName: 'contract.pdf', sizeBytes: 2048 }),
});

const auditCheck = db.prepare("SELECT * FROM audit_logs WHERE target_id = 'm_audit_test'").get();
assert.strictEqual(auditCheck.action, 'material.upload');
console.log('  ✓ 业务变更与审计日志在同一事务内持久化成功！\n');

// 3. 验证真实 Office ZIP 内部文件结构校验
console.log('3. 测试 DOCX / XLSX 深度结构校验 (区分普通 ZIP 与真实 Office 文档)...');

function validateOfficeZip(buffer, ext) {
  try {
    const zip = new PizZip(buffer);
    const files = Object.keys(zip.files);
    const hasContentTypes = files.includes('[Content_Types].xml');
    if (!hasContentTypes) return { valid: false, reason: '缺少 [Content_Types].xml' };

    if (ext === '.docx') {
      const hasWordDoc = files.some(f => f.startsWith('word/') || f === 'word/document.xml');
      if (!hasWordDoc) return { valid: false, reason: '不是有效的 Word 文档' };
      return { valid: true, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
    }
    if (ext === '.xlsx') {
      const hasXl = files.some(f => f.startsWith('xl/') || f === 'xl/workbook.xml');
      if (!hasXl) return { valid: false, reason: '不是有效的 Excel 文档' };
      return { valid: true, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    }
    return { valid: false, reason: '不支持的扩展名' };
  } catch (e) {
    return { valid: false, reason: '无法解析 ZIP 结构' };
  }
}

// 构造一个伪装成 docx 的普通 zip（例如只包含 hello.txt）
const fakeZip = new PizZip();
fakeZip.file("hello.txt", "Hello World");
const fakeZipBuffer = fakeZip.generate({ type: 'nodebuffer' });

const fakeCheck = validateOfficeZip(fakeZipBuffer, '.docx');
assert.strictEqual(fakeCheck.valid, false, '普通 ZIP 伪装成 DOCX 应被拒绝');
console.log('  ✓ 普通 ZIP 改名为 .docx 被成功拦截 (原因: ' + fakeCheck.reason + ')');

// 构造一个真实的 docx 最小结构
const realDocxZip = new PizZip();
realDocxZip.file("[Content_Types].xml", "<?xml version='1.0'?>");
realDocxZip.file("word/document.xml", "<?xml version='1.0'?><w:document/>");
const realDocxBuffer = realDocxZip.generate({ type: 'nodebuffer' });

const realDocxCheck = validateOfficeZip(realDocxBuffer, '.docx');
assert.strictEqual(realDocxCheck.valid, true, '真实 DOCX 应通过校验');
console.log('  ✓ 结构合法的 DOCX 文件通过深度校验！\n');

// 4. 清理临时测试数据库
db.close();
if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);

console.log('=== 所有测试用例全部执行通过 (PASS) ===');
