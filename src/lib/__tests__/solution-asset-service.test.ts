import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import PizZip from 'pizzip';
import { afterEach, describe, expect, it } from 'vitest';

import { getDb } from '@/lib/db/index';
import {
  createSolutionVersion,
  getSolutionVersion,
  publishSolutionVersion,
  updateDraftSolutionVersion,
} from '@/lib/repositories/solution-version-repo';
import { ImmutableVersionError, RepositoryNotFoundError } from '@/lib/repositories/workflow-errors';
import {
  deleteDraftSolution,
  deleteDraftSolutionAsset,
  replaceDraftSolutionAssets,
} from '@/lib/solution-asset-service';
import {
  commitPublishedDirectory,
  resolveStoragePath,
  saveDraftSolutionAsset,
} from '@/lib/solution-file-store';

const tenantIds: string[] = [];

function zipWith(requiredPath: string, content = '<root/>'): Buffer {
  return new PizZip().file(requiredPath, content).generate({ type: 'nodebuffer' });
}

function draftFiles(tenantId: string, solutionVersionId: string): string[] {
  return readdirSync(path.join(process.cwd(), 'data', 'solutions', tenantId, solutionVersionId, 'draft')).sort();
}

function createDraftWithAssets() {
  const tenantId = `asset-delete-tenant-${randomUUID()}`;
  const userId = `asset-delete-user-${randomUUID()}`;
  tenantIds.push(tenantId);
  const now = new Date().toISOString();
  const db = getDb();
  db.prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tenantId, tenantId, now);
  db.prepare(
    `INSERT INTO users (id, username, password_hash, role, tenant_id, created_at)
     VALUES (?, ?, 'hash', 'manager', ?, ?)`,
  ).run(userId, userId, tenantId, now);
  const draft = createSolutionVersion(tenantId, {
    name: 'Asset deletion draft',
    contract: { preserved: true },
    preflightRules: [{ preserved: true }],
    createdBy: userId,
  });
  const excel = saveDraftSolutionAsset(
    tenantId,
    draft.id,
    'excel',
    'calculation.xlsx',
    zipWith('xl/workbook.xml'),
  );
  const word = saveDraftSolutionAsset(
    tenantId,
    draft.id,
    'word',
    'report.docx',
    zipWith('word/document.xml'),
  );
  return {
    tenantId,
    userId,
    solution: updateDraftSolutionVersion(tenantId, draft.id, { excel, word }),
    excel,
    word,
  };
}

afterEach(() => {
  const db = getDb();
  tenantIds.splice(0).forEach((tenantId) => {
    db.prepare('DELETE FROM solution_versions WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM users WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(tenantId);
    rmSync(path.join(process.cwd(), 'data', 'solutions', tenantId), { recursive: true, force: true });
  });
});

describe('draft solution deletion', () => {
  it('deletes an unused draft and both uploaded assets', () => {
    const fixture = createDraftWithAssets();
    const excelPath = resolveStoragePath(fixture.excel.storagePath);
    const wordPath = resolveStoragePath(fixture.word.storagePath);

    const result = deleteDraftSolution(fixture.tenantId, fixture.solution.id);

    expect(result.cleanupPending).toBe(false);
    expect(getSolutionVersion(fixture.tenantId, fixture.solution.id)).toBeNull();
    expect(existsSync(excelPath)).toBe(false);
    expect(existsSync(wordPath)).toBe(false);
  });

  it('rejects published versions without removing their files or row', () => {
    const fixture = createDraftWithAssets();
    publishSolutionVersion(fixture.tenantId, fixture.solution.id, fixture.userId);

    expect(() => deleteDraftSolution(fixture.tenantId, fixture.solution.id))
      .toThrow(ImmutableVersionError);
    expect(getSolutionVersion(fixture.tenantId, fixture.solution.id)?.status).toBe('published');
    expect(existsSync(resolveStoragePath(fixture.excel.storagePath))).toBe(true);
    expect(existsSync(resolveStoragePath(fixture.word.storagePath))).toBe(true);
  });

  it('restores staged files when deleting the database row fails', () => {
    const fixture = createDraftWithAssets();
    const filesBefore = draftFiles(fixture.tenantId, fixture.solution.id);
    const trigger = `fail_solution_delete_${randomUUID().replace(/-/g, '')}`;
    const escapedId = fixture.solution.id.replace(/'/g, "''");
    const db = getDb();
    db.exec(
      `CREATE TEMP TRIGGER ${trigger}
       BEFORE DELETE ON solution_versions
       WHEN OLD.id = '${escapedId}'
       BEGIN SELECT RAISE(FAIL, 'forced delete failure'); END`,
    );
    try {
      expect(() => deleteDraftSolution(fixture.tenantId, fixture.solution.id))
        .toThrow('forced delete failure');
    } finally {
      db.exec(`DROP TRIGGER ${trigger}`);
    }

    expect(getSolutionVersion(fixture.tenantId, fixture.solution.id)?.status).toBe('draft');
    expect(draftFiles(fixture.tenantId, fixture.solution.id)).toEqual(filesBefore);
    expect(existsSync(resolveStoragePath(fixture.excel.storagePath))).toBe(true);
    expect(existsSync(resolveStoragePath(fixture.word.storagePath))).toBe(true);
  });
});

describe('draft solution asset deletion', () => {
  it('deletes only the requested kind and preserves the other asset and contract metadata', () => {
    const fixture = createDraftWithAssets();
    const excelPath = resolveStoragePath(fixture.excel.storagePath);
    const wordPath = resolveStoragePath(fixture.word.storagePath);

    const result = deleteDraftSolutionAsset(fixture.tenantId, fixture.solution.id, 'excel');

    expect(result.cleanupPending).toBe(false);
    expect(result.solution.excel).toBeNull();
    expect(result.solution.word).toEqual(fixture.word);
    expect(result.solution.contract).toEqual({ preserved: true });
    expect(result.solution.preflightRules).toEqual([{ preserved: true }]);
    expect(existsSync(excelPath)).toBe(false);
    expect(existsSync(wordPath)).toBe(true);
  });

  it('rejects published versions without touching their files', () => {
    const fixture = createDraftWithAssets();
    publishSolutionVersion(fixture.tenantId, fixture.solution.id, fixture.userId);

    expect(() => deleteDraftSolutionAsset(fixture.tenantId, fixture.solution.id, 'word'))
      .toThrow(ImmutableVersionError);
    expect(existsSync(resolveStoragePath(fixture.word.storagePath))).toBe(true);
  });

  it('rejects the wrong tenant and descriptors that target another tenant draft', () => {
    const fixture = createDraftWithAssets();
    const other = createDraftWithAssets();

    expect(() => deleteDraftSolutionAsset(other.tenantId, fixture.solution.id, 'excel'))
      .toThrow(RepositoryNotFoundError);

    updateDraftSolutionVersion(fixture.tenantId, fixture.solution.id, { excel: other.excel });
    expect(() => deleteDraftSolutionAsset(fixture.tenantId, fixture.solution.id, 'excel'))
      .toThrow('当前租户方案草稿目录');
    expect(existsSync(resolveStoragePath(other.excel.storagePath))).toBe(true);
  });
});

describe('draft solution asset replacement', () => {
  it('updates both descriptors together and removes both replaced files after success', () => {
    const fixture = createDraftWithAssets();
    const oldExcelPath = resolveStoragePath(fixture.excel.storagePath);
    const oldWordPath = resolveStoragePath(fixture.word.storagePath);

    const result = replaceDraftSolutionAssets(fixture.tenantId, fixture.solution.id, {
      excel: {
        fileName: 'replacement.xlsx',
        bytes: zipWith('xl/workbook.xml', '<workbook version="2"/>'),
        contract: { scalarKeys: ['SV_RESULT'] },
        preflightRules: { ok: true, issues: [] },
      },
      word: {
        fileName: 'replacement.docx',
        bytes: zipWith('word/document.xml', '<document version="2"/>'),
      },
    });

    expect(result.cleanupPending).toBe(false);
    expect(result.solution.excel?.fileName).toBe('replacement.xlsx');
    expect(result.solution.word?.fileName).toBe('replacement.docx');
    expect(result.solution.contract).toEqual({ scalarKeys: ['SV_RESULT'] });
    expect(result.solution.preflightRules).toEqual({ ok: true, issues: [] });
    expect(existsSync(resolveStoragePath(result.solution.excel!.storagePath))).toBe(true);
    expect(existsSync(resolveStoragePath(result.solution.word!.storagePath))).toBe(true);
    expect(existsSync(oldExcelPath)).toBe(false);
    expect(existsSync(oldWordPath)).toBe(false);
    expect(draftFiles(fixture.tenantId, fixture.solution.id)).toHaveLength(2);
  });

  it('rolls back the new Excel when the second uploaded file is invalid', () => {
    const fixture = createDraftWithAssets();
    const filesBefore = draftFiles(fixture.tenantId, fixture.solution.id);

    expect(() => replaceDraftSolutionAssets(fixture.tenantId, fixture.solution.id, {
      excel: {
        fileName: 'replacement.xlsx',
        bytes: zipWith('xl/workbook.xml', '<workbook version="2"/>'),
        contract: { scalarKeys: [] },
        preflightRules: { ok: true, issues: [] },
      },
      word: {
        fileName: 'invalid.docx',
        bytes: Buffer.from('not a docx'),
      },
    })).toThrow('文件不是标准 .docx 文档');

    expect(getSolutionVersion(fixture.tenantId, fixture.solution.id)?.excel).toEqual(fixture.excel);
    expect(getSolutionVersion(fixture.tenantId, fixture.solution.id)?.word).toEqual(fixture.word);
    expect(draftFiles(fixture.tenantId, fixture.solution.id)).toEqual(filesBefore);
  });

  it('removes both new files and preserves both old files when the metadata update fails', () => {
    const fixture = createDraftWithAssets();
    const filesBefore = draftFiles(fixture.tenantId, fixture.solution.id);
    const trigger = `fail_solution_asset_update_${randomUUID().replace(/-/g, '')}`;
    const escapedId = fixture.solution.id.replace(/'/g, "''");
    const db = getDb();
    db.exec(
      `CREATE TEMP TRIGGER ${trigger}
       BEFORE UPDATE ON solution_versions
       WHEN OLD.id = '${escapedId}'
       BEGIN SELECT RAISE(FAIL, 'forced metadata failure'); END`,
    );
    try {
      expect(() => replaceDraftSolutionAssets(fixture.tenantId, fixture.solution.id, {
        excel: {
          fileName: 'replacement.xlsx',
          bytes: zipWith('xl/workbook.xml', '<workbook version="3"/>'),
          contract: { scalarKeys: ['SV_RESULT'] },
          preflightRules: { ok: true, issues: [] },
        },
        word: {
          fileName: 'replacement.docx',
          bytes: zipWith('word/document.xml', '<document version="3"/>'),
        },
      })).toThrow('forced metadata failure');
    } finally {
      db.exec(`DROP TRIGGER ${trigger}`);
    }

    const unchanged = getSolutionVersion(fixture.tenantId, fixture.solution.id);
    expect(unchanged?.excel).toEqual(fixture.excel);
    expect(unchanged?.word).toEqual(fixture.word);
    expect(draftFiles(fixture.tenantId, fixture.solution.id)).toEqual(filesBefore);
    expect(existsSync(resolveStoragePath(fixture.excel.storagePath))).toBe(true);
    expect(existsSync(resolveStoragePath(fixture.word.storagePath))).toBe(true);
  });
});

describe('solution publish file commit', () => {
  it('falls back to copying when Windows refuses to rename the published directory', () => {
    const root = path.join(process.cwd(), 'data', 'solutions', `rename-fallback-${randomUUID()}`);
    const tempDir = path.join(root, '.published-temp.tmp');
    const targetDir = path.join(root, 'published');
    tenantIds.push(`rename-fallback-${path.basename(root).replace('rename-fallback-', '')}`);
    mkdirSync(tempDir, { recursive: true });
    writeFileSync(path.join(tempDir, 'calculation.xlsx'), Buffer.from('xlsx'));

    commitPublishedDirectory(tempDir, targetDir, () => {
      const error = new Error('operation not permitted') as NodeJS.ErrnoException;
      error.code = 'EPERM';
      throw error;
    });

    expect(existsSync(tempDir)).toBe(false);
    expect(readFileSync(path.join(targetDir, 'calculation.xlsx')).toString()).toBe('xlsx');
  });
});
