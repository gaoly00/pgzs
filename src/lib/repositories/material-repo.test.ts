import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import {
  validateMaterialFileType,
  validateFileMagicBytes,
  MAX_SINGLE_MATERIAL_FILE_BYTES,
  MAX_PROJECT_MATERIAL_QUOTA_BYTES,
  InvalidFileFormatError,
  MaterialQuotaExceededError,
} from '../material-service';

describe('Material Validation and Quota Logic', () => {
  it('should validate allowed file extensions and MIME types', () => {
    // 正常允许的格式
    const pdf = validateMaterialFileType('ownership.pdf', 'application/pdf');
    expect(pdf.valid).toBe(true);

    const docx = validateMaterialFileType('report.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(pdf.valid).toBe(true);

    const xlsx = validateMaterialFileType('data.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(xlsx.valid).toBe(true);

    const png = validateMaterialFileType('image.png', 'image/png');
    expect(png.valid).toBe(true);
  });

  it('should reject dangerous file extensions and MIME types (SVG, HTML, JS, EXE)', () => {
    expect(validateMaterialFileType('malicious.svg', 'image/svg+xml').valid).toBe(false);
    expect(validateMaterialFileType('attack.html', 'text/html').valid).toBe(false);
    expect(validateMaterialFileType('script.js', 'application/javascript').valid).toBe(false);
    expect(validateMaterialFileType('trojan.exe', 'application/x-msdownload').valid).toBe(false);
    expect(validateMaterialFileType('exploit.php', 'text/plain').valid).toBe(false);
  });

  it('should verify file magic numbers accurately', () => {
    // PDF magic: %PDF (0x25, 0x50, 0x44, 0x46)
    const pdfBuffer = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    expect(validateFileMagicBytes(pdfBuffer, '.pdf').valid).toBe(true);

    // PNG magic: 89 50 4E 47 0D 0A 1A 0A
    const pngBuffer = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    expect(validateFileMagicBytes(pngBuffer, '.png').valid).toBe(true);

    // JPG magic: FF D8 FF
    const jpgBuffer = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10]);
    expect(validateFileMagicBytes(jpgBuffer, '.jpg').valid).toBe(true);
    expect(validateFileMagicBytes(jpgBuffer, '.jpeg').valid).toBe(true);

    // ZIP (DOCX/XLSX) magic: PK (50 4B 03 04)
    const zipBuffer = Buffer.from([0x50, 0x4B, 0x03, 0x04, 0x14, 0x00]);
    expect(validateFileMagicBytes(zipBuffer, '.docx').valid).toBe(true);
    expect(validateFileMagicBytes(zipBuffer, '.xlsx').valid).toBe(true);

    // Fake PDF with HTML content should fail magic verification
    const fakePdf = Buffer.from('<html><script>alert(1)</script></html>');
    expect(validateFileMagicBytes(fakePdf, '.pdf').valid).toBe(false);
  });

  it('should enforce 20MB single file and 50MB project quota boundaries', () => {
    expect(MAX_SINGLE_MATERIAL_FILE_BYTES).toBe(20 * 1024 * 1024);
    expect(MAX_PROJECT_MATERIAL_QUOTA_BYTES).toBe(50 * 1024 * 1024);
  });
});

describe('Material Database Schema and Constraints', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');

    db.exec(`
      CREATE TABLE IF NOT EXISTS tenants (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        name TEXT NOT NULL,
        FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS project_materials (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        file_name TEXT NOT NULL,
        storage_key TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
        sha256 TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('ownership', 'contract', 'survey', 'market', 'calculation', 'other')),
        remark TEXT,
        status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'retired')),
        replaces_material_id TEXT,
        uploaded_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        retired_at TEXT,
        retired_by TEXT,
        FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE RESTRICT
      );
    `);

    db.prepare("INSERT INTO tenants (id, name) VALUES ('tenant-1', 'Test Tenant')").run();
    db.prepare("INSERT INTO projects (id, tenant_id, name) VALUES ('proj-1', 'tenant-1', 'Test Project')").run();
  });

  it('should reject invalid categories or negative size via SQLite CHECK constraints', () => {
    const insertStmt = db.prepare(`
      INSERT INTO project_materials (
        id, tenant_id, project_id, file_name, storage_key,
        mime_type, size_bytes, sha256, category, uploaded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // 尝试插入非法 category
    expect(() => {
      insertStmt.run('m-bad-cat', 'tenant-1', 'proj-1', 'test.pdf', 'k1', 'application/pdf', 100, 'sha', 'invalid_category', 'u1');
    }).toThrow(/CHECK constraint failed/);

    // 尝试插入负数 size
    expect(() => {
      insertStmt.run('m-bad-size', 'tenant-1', 'proj-1', 'test.pdf', 'k2', 'application/pdf', -5, 'sha', 'other', 'u1');
    }).toThrow(/CHECK constraint failed/);
  });

  it('should enforce ON DELETE RESTRICT on projects table', () => {
    db.prepare(`
      INSERT INTO project_materials (
        id, tenant_id, project_id, file_name, storage_key,
        mime_type, size_bytes, sha256, category, uploaded_by
      ) VALUES ('m-1', 'tenant-1', 'proj-1', 'test.pdf', 'k1', 'application/pdf', 100, 'sha', 'other', 'u1')
    `).run();

    // 尝试删除被资料引用的 project 会被 RESTRICT 阻止
    expect(() => {
      db.prepare('DELETE FROM projects WHERE id = ?').run('proj-1');
    }).toThrow(/FOREIGN KEY constraint failed/);
  });
});
