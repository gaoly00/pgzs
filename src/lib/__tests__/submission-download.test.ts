import PizZip from 'pizzip';
import { describe, expect, it } from 'vitest';

import {
  createIssuanceDocumentsZip,
  createSubmissionDocumentsZip,
  issuanceDownloadFileName,
  submissionDownloadFileName,
} from '@/lib/submission-download';

describe('submission download', () => {
  it('packages the frozen Excel and Word files together', () => {
    const bytes = createSubmissionDocumentsZip({
      calculationBytes: Buffer.from('frozen calculation'),
      reportBytes: Buffer.from('frozen report'),
      projectName: '紫雀路33号/项目',
      sequence: 2,
      stageLabel: '终审',
      versionLabel: '提交',
    });
    const zip = new PizZip(bytes);

    expect(zip.file('紫雀路33号_项目-第2版-终审-提交-测算表.xlsx')?.asText())
      .toBe('frozen calculation');
    expect(zip.file('紫雀路33号_项目-第2版-终审-提交-估价报告.docx')?.asText())
      .toBe('frozen report');
    expect(Object.keys(zip.files).sort()).toEqual([
      '紫雀路33号_项目-第2版-终审-提交-估价报告.docx',
      '紫雀路33号_项目-第2版-终审-提交-测算表.xlsx',
    ]);
  });

  it('builds a readable and filesystem-safe filename', () => {
    expect(submissionDownloadFileName({
      projectName: '紫雀路33号/项目',
      sequence: 2,
      stageLabel: '终审',
    })).toBe('紫雀路33号_项目-第2版-终审-提交文件.zip');
  });

  it('packages the final-approved Excel, Word, and PDF for formal issuance', () => {
    const bytes = createIssuanceDocumentsZip({
      calculationBytes: Buffer.from('approved calculation'),
      reportBytes: Buffer.from('approved report'),
      pdfBytes: Buffer.from('%PDF-1.7\napproved report'),
      projectName: '紫雀路33号/项目',
      sequence: 3,
    });
    const zip = new PizZip(bytes);

    expect(zip.file('紫雀路33号_项目-第3版-终审通过-测算表.xlsx')?.asText())
      .toBe('approved calculation');
    expect(zip.file('紫雀路33号_项目-第3版-终审通过-估价报告.docx')?.asText())
      .toBe('approved report');
    expect(zip.file('紫雀路33号_项目-第3版-终审通过-估价报告.pdf')?.asText())
      .toBe('%PDF-1.7\napproved report');
    expect(issuanceDownloadFileName({
      projectName: '紫雀路33号/项目',
      sequence: 3,
    })).toBe('紫雀路33号_项目-第3版-正式出具文件.zip');
  });
});
