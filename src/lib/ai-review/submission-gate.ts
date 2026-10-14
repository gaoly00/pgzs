import type { AiReviewRun } from '@/types/ai-review';

export class AiReviewSubmissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiReviewSubmissionError';
  }
}

export function assertAiReviewReadyForSubmission(input: {
  required: boolean;
  run?: AiReviewRun;
  currentHashes: { calculation: string; report: string };
}): AiReviewRun | undefined {
  if (!input.required) return undefined;
  const run = input.run;
  if (!run || run.status !== 'completed') {
    throw new AiReviewSubmissionError('请先完成当前版本的 AI 审核，再提交复审');
  }
  if (run.calculationHash !== input.currentHashes.calculation || run.reportHash !== input.currentHashes.report) {
    throw new AiReviewSubmissionError('Word 或 Excel 已在 AI 审核后修改，请重新运行 AI 审核');
  }
  const unhandled = [...run.localFindings, ...run.aiFindings]
    .filter((finding) => finding.severity !== 'advice')
    .filter((finding) => {
      const handling = run.handling[finding.id];
      return !handling || (handling.status === 'retained' && !handling.explanation?.trim());
    });
  if (unhandled.length > 0) {
    throw new AiReviewSubmissionError(
      `AI 审核还有 ${unhandled.length} 个问题未处理，请标记已处理或填写保留说明`,
    );
  }
  return run;
}
