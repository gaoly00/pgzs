import { randomUUID } from 'crypto';
import { chmodSync, existsSync, writeFileSync } from 'fs';
import path from 'path';
import PizZip from 'pizzip';
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildReviewDocumentKey,
  clearReviewWorkingCopies,
  createImmutableReviewReturnArtifact,
  ensureReviewWorkingCopy,
  readImmutableReviewReturnDocuments,
  readReviewWorkingCopy,
  removeUncommittedReviewReturnArtifact,
  verifyImmutableReviewReturnArtifact,
  writeReviewWorkingCopy,
} from '@/lib/review-artifact-store';
import {
  createImmutableSubmissionPackage,
  readImmutableSubmissionDocuments,
  removeUncommittedSubmissionPackage,
  verifyImmutableSubmissionPackage,
} from '@/lib/submission-package-store';

const submissionPackages: string[] = [];
const reviewPackages: string[] = [];
const workingCopies: Array<{ tenantId: string; projectId: string; submissionId: string }> = [];

function officeBytes(kind: 'excel' | 'word', marker: string): Buffer {
  const zip = new PizZip();
  zip.file(kind === 'excel' ? 'xl/workbook.xml' : 'word/document.xml', `<root>${marker}</root>`);
  return zip.generate({ type: 'nodebuffer' });
}

afterEach(() => {
  workingCopies.splice(0).forEach(clearReviewWorkingCopies);
  reviewPackages.splice(0).forEach((packagePath) => {
    if (existsSync(path.resolve(process.cwd(), packagePath))) removeUncommittedReviewReturnArtifact(packagePath);
  });
  submissionPackages.splice(0).forEach((packagePath) => {
    if (existsSync(path.resolve(process.cwd(), packagePath))) removeUncommittedSubmissionPackage(packagePath);
  });
});

describe('review artifact storage', () => {
  it('initializes an independent working copy without changing the immutable source', () => {
    const ids = {
      tenantId: `tenant-${randomUUID()}`,
      projectId: `project-${randomUUID()}`,
      submissionId: randomUUID(),
    };
    const originalCalculation = officeBytes('excel', 'original calculation');
    const originalReport = officeBytes('word', 'original report');
    const source = createImmutableSubmissionPackage({
      id: ids.submissionId,
      tenantId: ids.tenantId,
      projectId: ids.projectId,
      stage: 'review',
      solutionVersionId: 'solution-1',
      contentVersionIds: [],
      calculationBytes: originalCalculation,
      reportBytes: originalReport,
      extraction: {},
      preflight: {},
      content: {},
      reviewMetadata: {},
    });
    submissionPackages.push(source.packagePath);
    workingCopies.push(ids);

    for (const kind of ['excel', 'word'] as const) {
      ensureReviewWorkingCopy({ ...ids, sourcePackagePath: source.packagePath, kind });
    }
    const changedReport = officeBytes('word', 'reviewed report');
    writeReviewWorkingCopy({ ...ids, kind: 'word', bytes: changedReport });

    expect(readReviewWorkingCopy({ ...ids, kind: 'word' })).toEqual(changedReport);
    expect(readImmutableSubmissionDocuments(source.packagePath)).toEqual({
      calculationBytes: originalCalculation,
      reportBytes: originalReport,
    });
    expect(verifyImmutableSubmissionPackage(source.packagePath)).toEqual({ ok: true, errors: [] });
    expect(buildReviewDocumentKey({ ...ids, kind: 'word' }))
      .toBe(buildReviewDocumentKey({ ...ids, kind: 'word' }));
    expect(buildReviewDocumentKey({ ...ids, kind: 'word' })).toContain(`word-${ids.submissionId}-`);
  });

  it('freezes both reviewed documents and detects later changes', () => {
    const calculationBytes = officeBytes('excel', 'reviewed calculation');
    const reportBytes = officeBytes('word', 'reviewed report');
    const result = createImmutableReviewReturnArtifact({
      id: randomUUID(),
      tenantId: `tenant-${randomUUID()}`,
      projectId: `project-${randomUUID()}`,
      sourceSubmissionPackageId: randomUUID(),
      stage: 'final_review',
      reviewerId: `manager-${randomUUID()}`,
      baseCalculationHash: 'a'.repeat(64),
      baseReportHash: 'b'.repeat(64),
      calculationBytes,
      reportBytes,
      reviewedAt: '2026-07-28T00:00:00.000Z',
    });
    reviewPackages.push(result.packagePath);

    expect(verifyImmutableReviewReturnArtifact(result.packagePath, {
      artifactId: result.id,
      sourceSubmissionPackageId: result.manifest.sourceSubmissionPackageId,
      baseCalculationHash: result.baseCalculationHash,
      baseReportHash: result.baseReportHash,
      reviewedCalculationHash: result.reviewedCalculationHash,
      reviewedReportHash: result.reviewedReportHash,
      manifestHash: result.manifestHash,
    })).toEqual({ ok: true, errors: [] });
    expect(readImmutableReviewReturnDocuments(result.packagePath)).toEqual({ calculationBytes, reportBytes });

    const reportPath = path.join(process.cwd(), result.packagePath, 'report.docx');
    chmodSync(reportPath, 0o644);
    writeFileSync(reportPath, officeBytes('word', 'tampered'));
    expect(verifyImmutableReviewReturnArtifact(result.packagePath).errors)
      .toContain('report.docx hash does not match');
  });
});
