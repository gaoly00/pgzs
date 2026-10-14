import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';

import { closeDb, getDb } from '@/lib/db';
import { decryptApiKey, encryptApiKey } from '@/lib/ai-review/credential';
import { inspectReportArithmetic, inspectWorkbook } from '@/lib/ai-review/local-review';
import {
  getAiReviewPolicy,
  getAiServiceSummary,
  resolveAiService,
  saveAiReviewPolicy,
  saveAiService,
} from '@/lib/ai-review/repository';

const suffix = Math.random().toString(36).slice(2);
const tenantId = `ai-tenant-${suffix}`;
const adminId = `ai-admin-${suffix}`;
const valuerId = `ai-valuer-${suffix}`;

beforeAll(() => {
  process.env.SESSION_SECRET ||= 'vitest-ai-review-secret-with-sufficient-length';
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare('INSERT INTO tenants (id, name, normalized_name, created_at) VALUES (?, ?, ?, ?)')
    .run(tenantId, `AI 审核机构 ${suffix}`, `ai-review-${suffix}`, now);
  const insert = db.prepare('INSERT INTO users (id, username, display_name, password_hash, role, tenant_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insert.run(adminId, adminId, '机构管理员', 'hash', 'admin', tenantId, now);
  insert.run(valuerId, valuerId, '估价师', 'hash', 'valuer', tenantId, now);
});

afterAll(() => closeDb());

describe('AI review service configuration', () => {
  it('encrypts credentials with authenticated encryption', () => {
    const encrypted = encryptApiKey('sk-personal-secret');
    expect(encrypted).not.toContain('sk-personal-secret');
    expect(decryptApiKey(encrypted)).toBe('sk-personal-secret');
  });

  it('keeps an administrator personal service separate from the institution service', () => {
    expect(getAiReviewPolicy(tenantId).requireBeforeReview).toBe(false);
    saveAiService({ tenantId, scope: 'personal', userId: adminId, provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'personal-model', apiKey: 'sk-admin', enabled: true });
    expect(resolveAiService(tenantId, valuerId)).toBeNull();

    saveAiService({ tenantId, scope: 'institution', provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'institution-model', apiKey: 'sk-institution', enabled: true });
    expect(resolveAiService(tenantId, valuerId)).toEqual(expect.objectContaining({ scope: 'institution', model: 'institution-model', apiKey: 'sk-institution' }));
    expect(getAiServiceSummary(tenantId, 'personal', adminId).model).toBe('personal-model');
  });

  it('requires a new credential when switching providers', () => {
    expect(() => saveAiService({
      tenantId, scope: 'personal', userId: adminId, provider: 'deepseek',
      baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', enabled: true,
    })).toThrow('必须填写新的 API Key');
    const summary = saveAiService({
      tenantId, scope: 'personal', userId: adminId, provider: 'deepseek',
      baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: 'sk-deepseek', enabled: true,
    });
    expect(summary).toEqual(expect.objectContaining({ provider: 'deepseek', model: 'deepseek-chat' }));
    expect(resolveAiService(tenantId, adminId)).toEqual(expect.objectContaining({ provider: 'deepseek', apiKey: 'sk-deepseek' }));
  });

  it('lets the institution explicitly enable the submission requirement and personal services', () => {
    expect(saveAiReviewPolicy({ tenantId, updatedBy: adminId, requireBeforeReview: true, allowPersonalService: false }))
      .toEqual({ requireBeforeReview: true, allowPersonalService: false });
    expect(resolveAiService(tenantId, adminId, 'personal')).toBeNull();
  });
});

describe('deterministic AI pre-review checks', () => {
  it('finds explicit arithmetic errors in report text', () => {
    const findings = inspectReportArithmetic('估价对象总价计算如下：100 × 20 = 2500');
    expect(findings).toContainEqual(expect.objectContaining({ severity: 'error', targetType: 'report' }));
  });

  it('finds workbook error values and missing sheet references', () => {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([['结果'], ['#REF!']]);
    sheet.B2 = { t: 'n', v: 0, f: "'不存在的表'!A1+1" };
    sheet['!ref'] = 'A1:B2';
    XLSX.utils.book_append_sheet(workbook, sheet, '测算');
    const bytes = Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
    const result = inspectWorkbook(bytes);
    expect(result.findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'Excel 单元格存在公式错误' }),
      expect.objectContaining({ title: 'Excel 公式引用不存在的工作表' }),
    ]));
  });

  it('finds invalid weight totals and stale simple formula results', () => {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ['案例', '权重'],
      ['A', 0.4],
      ['B', 0.4],
      ['合计', 0.8],
    ]);
    sheet.C2 = { t: 'n', v: 999, f: 'B2+B3' };
    sheet['!ref'] = 'A1:C4';
    XLSX.utils.book_append_sheet(workbook, sheet, '比较法');
    const result = inspectWorkbook(Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })));
    expect(result.findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: '权重合计不是 100%' }),
      expect.objectContaining({ title: 'Excel 简单公式复算结果不一致' }),
    ]));
  });
});
