import { randomUUID } from 'crypto';

import { serializeAiReviewPacket } from '@/lib/ai-review/materials';
import type { AiReviewFinding, AiReviewPacket } from '@/types/ai-review';

type DeepSeekResponse = {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
};

export async function runDeepSeekReview(input: {
  baseUrl: string;
  apiKey: string;
  model: string;
  knowledge: string;
  packet: AiReviewPacket;
}): Promise<{
  findings: AiReviewFinding[];
  usage: { inputTokens: number | null; outputTokens: number | null; totalTokens: number | null };
}> {
  const systemPrompt = [
    '你是房地产估价报告提交复审前的质量审核助手。目标是找出具体问题，不打分，不判断合格或不合格。',
    '本地程序已负责明显公式错误；你负责专业逻辑、遗漏、前后矛盾及报告与测算表交叉核对。',
    '每个问题必须引用输入中的具体文字、数值、章节或工作表位置。证据不足时不要编造问题。',
    '你只能审核当前主题材料包，不能推断或要求查看整份报告。最多返回 10 个最明确的问题。',
    '严重程度：error=明确错误；review=需估价师重点核对；advice=建议完善。',
    '审核参考材料中的评分、扣分、等级、合格、不合格、一票否决和终止流程均已禁用。只能把其检查点转化为问题或核对建议。',
    '必须只输出一个合法 JSON 对象，不要输出 Markdown。JSON 格式为：',
    '{"findings":[{"severity":"error|review|advice","targetType":"report|calculation|cross_check|general","title":"问题标题","location":"具体位置或null","evidence":"原文或数值证据","message":"问题说明","suggestion":"处理建议","ruleRef":"审核关注点或null"}]}',
    `审核关注点：\n${input.knowledge}`,
  ].join('\n\n');
  const response = await fetch(`${input.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${input.apiKey}` },
    body: JSON.stringify({
      model: input.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: serializeAiReviewPacket(input.packet) },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.1,
      max_tokens: 3_000,
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`DeepSeek API 请求失败 (${response.status}): ${detail.slice(0, 300)}`);
  }
  const body = await response.json() as DeepSeekResponse;
  const content = body.choices?.[0]?.message?.content;
  if (!content) throw new Error('DeepSeek 未返回审核结果');
  let parsed: { findings?: Array<Omit<AiReviewFinding, 'id' | 'source'>> };
  try {
    const cleaned = content.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    parsed = JSON.parse(start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned) as { findings?: Array<Omit<AiReviewFinding, 'id' | 'source'>> };
  } catch {
    throw new Error('DeepSeek 返回的审核内容不完整，请重新运行当前审核主题');
  }
  if (!Array.isArray(parsed.findings)) throw new Error('DeepSeek 返回的审核结果格式无效');
  return {
    findings: parsed.findings.slice(0, 10).map((item) => ({ id: randomUUID(), source: 'ai', ...item })),
    usage: {
      inputTokens: body.usage?.prompt_tokens ?? null,
      outputTokens: body.usage?.completion_tokens ?? null,
      totalTokens: body.usage?.total_tokens ?? null,
    },
  };
}
