import { afterEach, describe, expect, it, vi } from 'vitest';

import { runOpenAiReview } from '@/lib/ai-review/openai-review';

afterEach(() => vi.unstubAllGlobals());

describe('OpenAI review adapter', () => {
  it('sends only the selected packet through the structured response API', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      output_text: JSON.stringify({ findings: [] }),
      usage: { input_tokens: 80, output_tokens: 10, total_tokens: 90 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await runOpenAiReview({
      baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-test', model: 'gpt-test', knowledge: '核对总价',
      packet: {
        id: 'cross_check', topic: 'cross_check', title: '交叉核对', focus: '核对总价',
        reportSnippets: [{ location: '报告文本第 8 行', text: '估价结果 100 万元' }],
        workbookSnippets: [{ location: '汇总表第 6 行', text: '估价结果 98 万元' }],
      },
    });

    expect(result.usage.totalTokens).toBe(90);
    const request = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(request.input).toContain('估价结果 100 万元');
    expect(request.input).toContain('估价结果 98 万元');
    expect(request.input).not.toContain('reportText');
    expect(request.input).not.toContain('workbookSummary');
    expect(request.text.format.type).toBe('json_schema');
  });
});
