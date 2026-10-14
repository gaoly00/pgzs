import { chmodSync, existsSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { afterEach, describe, expect, it } from 'vitest';

import {
  createImmutableSubmissionPackage,
  readImmutableSubmissionDocuments,
  removeUncommittedSubmissionPackage,
  verifyImmutableSubmissionPackage,
} from '@/lib/submission-package-store';

const created: string[] = [];

afterEach(() => {
  created.splice(0).forEach((packagePath) => {
    if (existsSync(path.resolve(process.cwd(), packagePath))) removeUncommittedSubmissionPackage(packagePath);
  });
});

describe('immutable submission package', () => {
  it('writes a manifest with hashes and detects later file changes', () => {
    const result = createImmutableSubmissionPackage({
      id: randomUUID(),
      tenantId: `tenant-${randomUUID()}`,
      projectId: `project-${randomUUID()}`,
      stage: 'review',
      solutionVersionId: 'solution-1',
      contentVersionIds: ['content-1'],
      methodProfileId: 'cost-approach+income-approach',
      methodSelection: ['cost-approach', 'income-approach'],
      calculationBytes: Buffer.from('calculation'),
      reportBytes: Buffer.from('report'),
      extraction: { scalars: { price: 1 } },
      preflight: { ok: true, issues: [] },
      content: { market: 'content' },
      reviewMetadata: { comment: 'submit' },
    });
    created.push(result.packagePath);

    expect(result.manifestHash).toMatch(/^[a-f0-9]{64}$/);
    expect(result.manifest).toMatchObject({
      schemaVersion: 2,
      methodProfileId: 'cost-approach+income-approach',
      methodSelection: ['cost-approach', 'income-approach'],
    });
    const expected = {
      manifestHash: result.manifestHash,
      submissionId: result.id,
      tenantId: result.manifest.tenantId,
      projectId: result.manifest.projectId,
      stage: result.manifest.stage,
      calculationHash: result.calculationHash,
      reportHash: result.reportHash,
    };
    expect(verifyImmutableSubmissionPackage(result.packagePath, expected)).toEqual({ ok: true, errors: [] });
    expect(readImmutableSubmissionDocuments(result.packagePath)).toEqual({
      calculationBytes: Buffer.from('calculation'),
      reportBytes: Buffer.from('report'),
    });

    const reportPath = path.join(process.cwd(), result.packagePath, 'report.docx');
    chmodSync(reportPath, 0o644);
    writeFileSync(reportPath, Buffer.from('changed'));
    expect(verifyImmutableSubmissionPackage(result.packagePath)).toEqual({
      ok: false,
      errors: expect.arrayContaining([expect.stringContaining('report.docx')]),
    });

    const manifestPath = path.join(process.cwd(), result.packagePath, 'manifest.json');
    chmodSync(manifestPath, 0o644);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.files['report.docx'] = {
      sha256: result.calculationHash,
      size: Buffer.from('changed').length,
    };
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    expect(verifyImmutableSubmissionPackage(result.packagePath, expected)).toEqual({
      ok: false,
      errors: expect.arrayContaining(['manifest.json hash 不一致']),
    });
  });

  it('freezes an issuance PDF in the manifest and detects PDF tampering', () => {
    const pdfBytes = Buffer.from('%PDF-1.7\nissued artifact');
    const result = createImmutableSubmissionPackage({
      id: randomUUID(),
      tenantId: `tenant-${randomUUID()}`,
      projectId: `project-${randomUUID()}`,
      stage: 'issuance',
      solutionVersionId: 'solution-1',
      contentVersionIds: [],
      calculationBytes: Buffer.from('calculation'),
      reportBytes: Buffer.from('report'),
      pdfBytes,
      extraction: {},
      preflight: { ok: true },
      content: {},
      reviewMetadata: { action: 'issue' },
    });
    created.push(result.packagePath);

    expect(result.manifest.schemaVersion).toBe(3);
    expect(result.pdfHash).toMatch(/^[a-f0-9]{64}$/);
    expect(result.manifest.files['report.pdf']).toEqual({
      sha256: result.pdfHash,
      size: pdfBytes.length,
    });
    expect(readImmutableSubmissionDocuments(result.packagePath).pdfBytes).toEqual(pdfBytes);
    expect(verifyImmutableSubmissionPackage(result.packagePath, { pdfHash: result.pdfHash })).toEqual({
      ok: true,
      errors: [],
    });

    const pdfPath = path.join(process.cwd(), result.packagePath, 'report.pdf');
    chmodSync(pdfPath, 0o644);
    writeFileSync(pdfPath, Buffer.from('%PDF-1.7\ntampered'));
    expect(verifyImmutableSubmissionPackage(result.packagePath, { pdfHash: result.pdfHash })).toEqual({
      ok: false,
      errors: expect.arrayContaining([expect.stringContaining('report.pdf')]),
    });
  });
});
