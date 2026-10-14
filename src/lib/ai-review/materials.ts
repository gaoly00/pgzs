import * as XLSX from 'xlsx';

import type { MethodKey } from '@/lib/solution-contract';
import type { AiReviewPacket, AiReviewSnippet, AiReviewTopic } from '@/types/ai-review';

const MAX_REPORT_SHARE = 0.4;
const MAX_REPORT_CHARS = 24_000;
const MAX_WORKBOOK_CHARS = 24_000;
const MAX_PACKET_REPORT_CHARS = 4_000;
const MAX_PACKET_WORKBOOK_CHARS = 4_000;
const MAX_SNIPPET_CHARS = 900;

type TopicDefinition = {
  topic: AiReviewTopic;
  title: string;
  focus: string;
  reportKeywords: RegExp;
  workbookKeywords: RegExp;
};

const DEFINITIONS: Record<AiReviewTopic, TopicDefinition> = {
  foundation: {
    topic: 'foundation', title: '基础信息与专业逻辑',
    focus: '核对估价目的、对象、价值时点、价值类型、方法选择、假设限制和结论之间是否完整且一致。',
    reportKeywords: /估价目的|估价对象|价值时点|价值类型|估价方法|技术路线|估价假设|限制条件|估价依据|估价结论|致委托人函/,
    workbookKeywords: /项目名称|估价对象|价值时点|价值类型|估价目的|估价结果|评估结果|单价|总价/,
  },
  rights: {
    topic: 'rights', title: '权属与对象边界',
    focus: '核对权利人、权利性质、用途、面积、期限、他项权利和估价对象范围是否存在遗漏或矛盾。',
    reportKeywords: /权属|权利人|所有权|使用权|不动产权|土地证|房产证|用途|面积|年期|期限|抵押|查封|他项权利|共有|租赁/,
    workbookKeywords: /权属|权利人|用途|面积|年期|期限|抵押|查封|容积率|土地使用权/,
  },
  cross_check: {
    topic: 'cross_check', title: '报告与测算表交叉核对',
    focus: '核对报告和测算表中的面积、日期、单价、总价、方法结果、权重及最终结论是否一致。',
    reportKeywords: /建筑面积|土地面积|价值时点|单价|总价|估价结果|评估结果|测算结果|权重|人民币|万元|元\/平方米/,
    workbookKeywords: /建筑面积|土地面积|价值时点|单价|总价|估价结果|评估结果|测算结果|权重|合计|汇总/,
  },
  sales: {
    topic: 'sales', title: '比较法',
    focus: '核对可比实例、交易情况、市场状况、房地产状况修正、修正方向幅度及比准结果。',
    reportKeywords: /比较法|市场比较法|可比实例|交易实例|交易情况|市场状况|区位状况|实物状况|权益状况|比准价格|修正系数/,
    workbookKeywords: /比较法|可比实例|交易实例|交易情况|市场状况|区位状况|实物状况|权益状况|比准价格|修正系数/,
  },
  income: {
    topic: 'income', title: '收益法',
    focus: '核对租金收入、空置率、运营费用、净收益、收益期限、增长率、还原率和收益价值。',
    reportKeywords: /收益法|租金|租约|空置率|运营费用|管理费|维修费|保险费|净收益|收益期限|增长率|还原率|报酬率|资本化率/,
    workbookKeywords: /收益法|租金|空置率|运营费用|净收益|收益期限|增长率|还原率|报酬率|资本化率|折现/,
  },
  cost: {
    topic: 'cost', title: '成本法与假设开发法',
    focus: '核对土地和建筑物成本、税费、资金成本、利润、折旧成新、开发周期、折现及现金流时点。',
    reportKeywords: /成本法|假设开发法|土地取得成本|建安成本|管理费用|销售费用|税费|资金成本|开发利润|成新率|折旧|开发周期|折现率/,
    workbookKeywords: /成本法|假设开发法|土地取得成本|建安成本|管理费用|销售费用|税费|资金成本|开发利润|成新率|折旧|开发周期|折现率/,
  },
  special: {
    topic: 'special', title: '专项场景',
    focus: '仅针对材料中实际出现的抵押、司法、征收、历史建筑、特殊用途、投资性房地产或土地估价场景核对专项问题。',
    reportKeywords: /抵押|司法|涉执|拍卖|征收|拆迁|历史建筑|文物|保护建筑|特殊用途|新兴用途|投资性房地产|土地估价|宗地|地价/,
    workbookKeywords: /抵押|司法|拍卖|征收|历史建筑|特殊用途|投资性房地产|土地估价|宗地|地价/,
  },
};

function redact(text: string): string {
  return text
    .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, '[手机号已脱敏]')
    .replace(/(?<!\d)\d{6}(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g, '[身份证号已脱敏]')
    .replace(/(?<!\d)(?:\d[ -]?){16,19}(?!\d)/g, '[银行卡号已脱敏]');
}

function clip(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - 1))}…`;
}

function reportCandidates(text: string, keywords: RegExp): Array<AiReviewSnippet & { key: string }> {
  const lines = text.replace(/\r\n/g, '\n').split('\n').map((line) => line.trim());
  return lines.flatMap((line, index) => {
    const match = line.match(keywords);
    if (!match || match.index === undefined) return [];
    const start = Math.max(0, match.index - 180);
    const end = Math.min(line.length, match.index + match[0].length + 600);
    const excerpt = `${start > 0 ? '…' : ''}${line.slice(start, end)}${end < line.length ? '…' : ''}`;
    return [{
      key: String(index),
      location: `报告文本第 ${index + 1} 行`,
      text: redact(clip(excerpt, MAX_SNIPPET_CHARS)),
    }];
  }).filter((item) => item.text.length > 0);
}

function selectedColumns(values: string[], keywords: RegExp, includeValueColumn: boolean): number[] {
  const selected = new Set<number>();
  values.forEach((value, index) => {
    if (!keywords.test(value)) return;
    selected.add(index);
    if (includeValueColumn && index + 1 < values.length) selected.add(index + 1);
  });
  return [...selected].sort((left, right) => left - right);
}

function renderWorkbookRow(row: unknown[], rowNumber: number, columns: number[]): string {
  const cells = columns.flatMap((column) => {
    const value = String(row[column] ?? '').trim();
    return value ? [`${XLSX.utils.encode_col(column)}=${value}`] : [];
  });
  return cells.length > 0 ? `${rowNumber}: ${cells.join(' | ')}` : '';
}

function workbookCandidates(bytes: Buffer, keywords: RegExp): AiReviewSnippet[] {
  const workbook = XLSX.read(bytes, { type: 'buffer', cellFormula: true, cellText: true, cellDates: true });
  const snippets: AiReviewSnippet[] = [];
  for (const sheetName of workbook.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, raw: false, defval: '' });
    rows.forEach((row, rowIndex) => {
      const values = row.map((value) => String(value).trim());
      const rowText = values.join(' | ');
      if (!rowText || !keywords.test(rowText)) return;
      const matchingCells = values.filter((value) => keywords.test(value)).length;
      const looksLikeTableHeader = values.length >= 2 && matchingCells >= 2 && values.every((value) => !/^-?[\d,.]+%?$/.test(value));
      const start = rowIndex;
      const end = looksLikeTableHeader ? Math.min(rows.length - 1, rowIndex + 3) : rowIndex;
      const columns = selectedColumns(values, keywords, !looksLikeTableHeader);
      const text = rows.slice(start, end + 1)
        .map((values, offset) => renderWorkbookRow(values, start + offset + 1, columns))
        .filter(Boolean).join('\n');
      if (text) snippets.push({
        location: start === end ? `${sheetName} 第 ${start + 1} 行` : `${sheetName} 第 ${start + 1}-${end + 1} 行`,
        text: redact(clip(text, MAX_SNIPPET_CHARS)),
      });
    });
  }
  return snippets;
}

function takeWithinLimit<T extends AiReviewSnippet>(items: T[], limit: number): AiReviewSnippet[] {
  const selected: AiReviewSnippet[] = [];
  let used = 0;
  for (const item of items) {
    const remaining = limit - used;
    if (remaining <= 0) break;
    const text = clip(item.text, remaining);
    if (!text) continue;
    selected.push({ location: item.location, text });
    used += text.length;
  }
  return selected;
}

function activeDefinitions(methods: MethodKey[], reportText: string): TopicDefinition[] {
  const definitions = [DEFINITIONS.foundation, DEFINITIONS.rights, DEFINITIONS.cross_check];
  if (methods.includes('sales-comp')) definitions.push(DEFINITIONS.sales);
  if (methods.includes('income-approach')) definitions.push(DEFINITIONS.income);
  if (methods.includes('cost-approach')) definitions.push(DEFINITIONS.cost);
  if (DEFINITIONS.special.reportKeywords.test(reportText)) definitions.push(DEFINITIONS.special);
  return definitions;
}

export function buildAiReviewPackets(input: {
  reportText: string;
  workbookBytes: Buffer;
  methods: MethodKey[];
}): AiReviewPacket[] {
  const definitions = activeDefinitions(input.methods, input.reportText);
  const totalReportLimit = Math.min(MAX_REPORT_CHARS, Math.floor(input.reportText.length * MAX_REPORT_SHARE));
  const perPacketReportLimit = Math.min(MAX_PACKET_REPORT_CHARS, Math.floor(totalReportLimit / Math.max(1, definitions.length)));
  const perPacketWorkbookLimit = Math.min(MAX_PACKET_WORKBOOK_CHARS, Math.floor(MAX_WORKBOOK_CHARS / Math.max(1, definitions.length)));

  return definitions.map((definition) => ({
    id: definition.topic,
    topic: definition.topic,
    title: definition.title,
    focus: definition.focus,
    reportSnippets: takeWithinLimit(reportCandidates(input.reportText, definition.reportKeywords), perPacketReportLimit),
    workbookSnippets: takeWithinLimit(workbookCandidates(input.workbookBytes, definition.workbookKeywords), perPacketWorkbookLimit),
  })).filter((packet) => packet.reportSnippets.length > 0 || packet.workbookSnippets.length > 0);
}

export function serializeAiReviewPacket(packet: AiReviewPacket): string {
  return JSON.stringify({
    topic: packet.title,
    focus: packet.focus,
    reportExcerpts: packet.reportSnippets,
    workbookExcerpts: packet.workbookSnippets,
  });
}
