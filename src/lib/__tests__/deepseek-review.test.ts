import { afterEach, describe, expect, it, vi } from 'vitest';

import { runDeepSeekReview } from '@/lib/ai-review/deepseek-review';

afterEach(() => vi.unstubAllGlobals());

describe('DeepSeek review adapter', () => {
  it('uses JSON mode and maps findings and token usage', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ findings: [{
        severity: 'review', targetType: 'cross_check', title: '总价需核对', location: '报告结论',
        evidence: '报告 100 万，测算表 98 万', message: '报告与测算表总价不一致',
        suggestion: '核对最终结论', ruleRef: '交叉核对',
      }] }) } }],
      usage: { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await runDeepSeekReview({
      baseUrl: 'https://api.deepseek.com', apiKey: 'sk-test', model: 'deepseek-chat',
      knowledge: '检查总价一致性',
      packet: {
        id: 'cross_check', topic: 'cross_check', title: '交叉核对', focus: '检查总价一致性',
        reportSnippets: [{ location: '报告第 10 行', text: '报告总价 100 万' }],
        workbookSnippets: [{ location: '汇总表第 8 行', text: '测算表总价 98 万' }],
      },
    });

    expect(result.findings).toContainEqual(expect.objectContaining({ source: 'ai', title: '总价需核对' }));
    expect(result.usage).toEqual({ inputTokens: 1000, outputTokens: 200, totalTokens: 1200 });
    expect(fetchMock).toHaveBeenCalledWith('https://api.deepseek.com/chat/completions', expect.objectContaining({ method: 'POST' }));
    const request = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(request).toEqual(expect.objectContaining({ model: 'deepseek-chat', response_format: { type: 'json_object' } }));
    const material = request.messages[1].content as string;
    expect(material).toContain('报告总价 100 万');
    expect(material).toContain('测算表总价 98 万');
    expect(material).not.toContain('reportText');
    expect(material).not.toContain('workbookSummary');
  });

  it('does not treat an empty or malformed response as a successful review', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [] }), { status: 200 })));
    await expect(runDeepSeekReview({
      baseUrl: 'https://api.deepseek.com', apiKey: 'sk-test', model: 'deepseek-chat',
      knowledge: '',
      packet: { id: 'foundation', topic: 'foundation', title: '基础信息', focus: '', reportSnippets: [], workbookSnippets: [] },
    })).rejects.toThrow('未返回审核结果');
  });

  it('accepts a fenced JSON response without requesting more report content', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '```json\n{"findings":[]}\n```' } }],
    }), { status: 200 })));
    const result = await runDeepSeekReview({
      baseUrl: 'https://api.deepseek.com', apiKey: 'sk-test', model: 'deepseek-chat', knowledge: '',
      packet: { id: 'rights', topic: 'rights', title: '权属', focus: '', reportSnippets: [], workbookSnippets: [] },
    });
    expect(result.findings).toEqual([]);
  });
});
