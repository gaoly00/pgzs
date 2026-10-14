import { randomUUID } from 'crypto';

import { serializeAiReviewPacket } from '@/lib/ai-review/materials';
import type { AiReviewFinding, AiReviewPacket } from '@/types/ai-review';

const FINDING_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['findings'],
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['severity', 'targetType', 'title', 'location', 'evidence', 'message', 'suggestion', 'ruleRef'],
        properties: {
          severity: { type: 'string', enum: ['error', 'review', 'advice'] },
          targetType: { type: 'string', enum: ['report', 'calculation', 'cross_check', 'general'] },
          title: { type: 'string' }, location: { type: ['string', 'null'] }, evidence: { type: 'string' },
          message: { type: 'string' }, suggestion: { type: 'string' }, ruleRef: { type: ['string', 'null'] },
        },
      },
    },
  },
};

function responseText(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  const direct = (body as { output_text?: unknown }).output_text;
  if (typeof direct === 'string') return direct;
  const output = (body as { output?: unknown }).output;
  if (!Array.isArray(output)) return '';
  return output.flatMap((item) => {
    if (!item || typeof item !== 'object' || !Array.isArray((item as { content?: unknown }).content)) return [];
    return (item as { content: Array<{ text?: unknown }> }).content.map((content) => typeof content.text === 'string' ? content.text : '');
  }).join('');
}

export async function runOpenAiReview(input: {
  baseUrl: string; apiKey: string; model: string; knowledge: string; packet: AiReviewPacket;
}): Promise<{ findings: AiReviewFinding[]; usage: { inputTokens: number | null; outputTokens: number | null; totalTokens: number | null } }> {
  const response = await fetch(`${input.baseUrl.replace(/\/$/, '')}/responses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${input.apiKey}` },
    body: JSON.stringify({
      model: input.model,
      instructions: [
        '你是房地产估价报告提交复审前的质量审核助手。目标是找出具体问题，不打分，不判断合格或不合格。',
        '本地程序已负责明显公式错误；你负责专业逻辑、遗漏、前后矛盾及报告与测算表交叉核对。',
        '每个问题必须引用输入中的具体文字、数值、章节或工作表位置。证据不足时不要编造问题。',
        '你只能审核当前主题材料包，不能推断或要求查看整份报告。最多返回 10 个最明确的问题。',
        '审核参考材料中的评分、扣分、等级、合格、不合格、一票否决和终止流程均已禁用。只能把其检查点转化为问题或核对建议。',
        '严重程度：error=明确错误；review=需估价师重点核对；advice=建议完善。',
        `审核关注点：\n${input.knowledge}`,
      ].join('\n\n'),
      input: serializeAiReviewPacket(input.packet),
      max_output_tokens: 4_000,
      text: { format: { type: 'json_schema', name: 'appraisal_review_findings', strict: true, schema: FINDING_SCHEMA } },
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`AI service request failed (${response.status}): ${detail.slice(0, 300)}`);
  }
  const body = await response.json() as { usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number } };
  const text = responseText(body);
  const parsed = JSON.parse(text) as { findings?: Array<Omit<AiReviewFinding, 'id' | 'source'>> };
  if (!Array.isArray(parsed.findings)) throw new Error('AI service returned an invalid review result');
  return {
    findings: parsed.findings.slice(0, 10).map((item) => ({ id: randomUUID(), source: 'ai', ...item })),
    usage: {
      inputTokens: body.usage?.input_tokens ?? null,
      outputTokens: body.usage?.output_tokens ?? null,
      totalTokens: body.usage?.total_tokens ?? null,
    },
  };
}
