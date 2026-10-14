import { describe, expect, it } from 'vitest';

import { assertAiReviewReadyForSubmission } from '@/lib/ai-review/submission-gate';
import type { AiReviewRun } from '@/types/ai-review';

function run(overrides: Partial<AiReviewRun> = {}): AiReviewRun {
  return {
    id: 'run-1', tenantId: 'tenant-1', projectId: 'project-1', requestedBy: 'user-1',
    calculationHash: 'calculation-1', reportHash: 'report-1', status: 'completed',
    serviceScope: 'personal', provider: 'openai', model: 'model-1',
    localFindings: [], aiFindings: [], handling: {}, errorMessage: null,
    usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 },
    rulesVersion: 'rules-1', startedAt: '2026-08-13T00:00:00.000Z', completedAt: '2026-08-13T00:01:00.000Z',
    ...overrides,
  };
}

const hashes = { calculation: 'calculation-1', report: 'report-1' };

describe('AI review submission gate', () => {
  it('does not affect institutions that have not enabled the requirement', () => {
    expect(assertAiReviewReadyForSubmission({ required: false, currentHashes: hashes })).toBeUndefined();
  });

  it('requires a completed review for the exact current files', () => {
    expect(() => assertAiReviewReadyForSubmission({ required: true, currentHashes: hashes })).toThrow('请先完成');
    expect(() => assertAiReviewReadyForSubmission({ required: true, currentHashes: hashes, run: run({ reportHash: 'old' }) })).toThrow('重新运行');
  });

  it('requires errors and review findings to be handled but leaves advice non-blocking', () => {
    const findings = [
      { id: 'error-1', source: 'local', severity: 'error', targetType: 'report', title: '错误', location: null, evidence: '证据', message: '错误', suggestion: '修改', ruleRef: null },
      { id: 'advice-1', source: 'ai', severity: 'advice', targetType: 'general', title: '建议', location: null, evidence: '证据', message: '建议', suggestion: '完善', ruleRef: null },
    ] as AiReviewRun['localFindings'];
    expect(() => assertAiReviewReadyForSubmission({ required: true, currentHashes: hashes, run: run({ localFindings: findings }) })).toThrow('1 个问题未处理');
    expect(assertAiReviewReadyForSubmission({
      required: true,
      currentHashes: hashes,
      run: run({ localFindings: findings, handling: { 'error-1': { status: 'retained', explanation: '本项目适用的特殊情况', updatedAt: 'now', updatedBy: 'user-1' } } }),
    })?.id).toBe('run-1');
  });
});
