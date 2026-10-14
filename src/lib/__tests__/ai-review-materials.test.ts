import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';

import { buildAiReviewPackets, serializeAiReviewPacket } from '@/lib/ai-review/materials';

function workbookBytes(): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['项目名称', '测试项目'],
    ['估价结果', '98 万元'],
    ['内部备注', 'WORKBOOK_IRRELEVANT_MARKER'],
    ['普通空白', '无需审核'],
  ]), '汇总表');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['可比实例', '成交单价', '修正系数'],
    ['案例 A', 10000, 1.03],
  ]), '比较法');
  return Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
}

describe('AI review material minimization', () => {
  it('selects located topic excerpts, redacts identifiers, and excludes unrelated report content', () => {
    const unrelated = `UNRELATED_PRIVATE_MARKER_${'Z'.repeat(3000)}`;
    const reportText = [
      '房地产估价报告',
      '估价目的：抵押贷款参考。联系人手机号 13800138000，身份证号 11010519491231002X。',
      '估价结论：总价 100 万元。',
      '普通内部工作记录',
      unrelated,
      '比较法测算',
      '选取三个可比实例并进行市场状况修正。',
    ].join('\n');
    const packets = buildAiReviewPackets({ reportText, workbookBytes: workbookBytes(), methods: ['sales-comp'] });
    const outbound = packets.map(serializeAiReviewPacket).join('\n');

    expect(packets.map((packet) => packet.topic)).toEqual(expect.arrayContaining(['foundation', 'cross_check', 'sales', 'special']));
    expect(outbound).toContain('报告文本第');
    expect(outbound).toContain('汇总表 第');
    expect(outbound).toContain('[手机号已脱敏]');
    expect(outbound).toContain('[身份证号已脱敏]');
    expect(outbound).not.toContain('13800138000');
    expect(outbound).not.toContain('11010519491231002X');
    expect(outbound).not.toContain('UNRELATED_PRIVATE_MARKER');
    expect(outbound).not.toContain('WORKBOOK_IRRELEVANT_MARKER');
    expect(outbound.length).toBeLessThan(reportText.length + 24_000);
  });

  it('keeps each serialized material packet bounded', () => {
    const repeated = Array.from({ length: 500 }, (_, index) => `估价结果第 ${index + 1} 项：总价 ${index + 1} 万元`).join('\n');
    const packets = buildAiReviewPackets({ reportText: repeated, workbookBytes: workbookBytes(), methods: [] });
    expect(packets.length).toBeGreaterThan(0);
    expect(packets.every((packet) => packet.reportSnippets.reduce((sum, item) => sum + item.text.length, 0) <= 4_000)).toBe(true);
    expect(packets.every((packet) => packet.workbookSnippets.reduce((sum, item) => sum + item.text.length, 0) <= 4_000)).toBe(true);
  });
});
