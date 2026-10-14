import { randomUUID } from 'crypto';

import mammoth from 'mammoth';
import * as XLSX from 'xlsx';

import type { AiReviewFinding } from '@/types/ai-review';

const ERROR_VALUES = new Set(['#REF!', '#DIV/0!', '#VALUE!', '#N/A', '#NAME?', '#NUM!', '#NULL!']);

function finding(input: Omit<AiReviewFinding, 'id' | 'source'>): AiReviewFinding {
  return { id: randomUUID(), source: 'local', ...input };
}

function referencedSheets(formula: string): string[] {
  const matches = formula.matchAll(/(?:'((?:[^']|'')+)'|([\p{L}\p{N}_ .-]+))!/gu);
  return [...matches].map((match) => (match[1] || match[2] || '').replace(/''/g, "'").trim()).filter(Boolean);
}

function numericCell(sheet: XLSX.WorkSheet, address: string): number | null {
  const value = sheet[address]?.v;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function simpleFormulaValue(sheet: XLSX.WorkSheet, formula: string): number | null {
  let expression = formula.replace(/^=/, '');
  expression = expression.replace(/SUM\(([A-Z]+\d+):([A-Z]+\d+)\)/gi, (_match, start: string, end: string) => {
    try {
      const range = XLSX.utils.decode_range(`${start}:${end}`);
      let total = 0;
      for (let row = range.s.r; row <= range.e.r; row += 1) {
        for (let column = range.s.c; column <= range.e.c; column += 1) {
          const value = numericCell(sheet, XLSX.utils.encode_cell({ r: row, c: column }));
          if (value !== null) total += value;
        }
      }
      return String(total);
    } catch { return 'NaN'; }
  });
  expression = expression.replace(/\$?([A-Z]{1,3})\$?(\d+)/gi, (_match, column: string, row: string) => {
    const value = numericCell(sheet, `${column.toUpperCase()}${row}`);
    return value === null ? 'NaN' : String(value);
  });
  return calculate(expression);
}

function inspectWeightColumns(sheetName: string, sheet: XLSX.WorkSheet): AiReviewFinding[] {
  const findings: AiReviewFinding[] = [];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });
  rows.forEach((row, rowIndex) => {
    row.forEach((value, columnIndex) => {
      if (typeof value !== 'string' || !/权重|权数/.test(value)) return;
      const values: number[] = [];
      for (let next = rowIndex + 1; next < Math.min(rows.length, rowIndex + 30); next += 1) {
        const rowLabel = rows[next]?.map((item) => typeof item === 'string' ? item : '').join(' ');
        if (/合计|总计/.test(rowLabel)) break;
        const candidate = rows[next]?.[columnIndex];
        if (typeof candidate === 'number') values.push(candidate);
        else if (values.length > 0) break;
      }
      if (values.length < 2) return;
      const total = values.reduce((sum, item) => sum + item, 0);
      const normalized = total <= 1.01 ? total * 100 : total;
      if (Math.abs(normalized - 100) > 0.1) {
        findings.push(finding({
          severity: 'error', targetType: 'calculation', title: '权重合计不是 100%',
          location: `${sheetName}!${XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex })}`,
          evidence: `连续 ${values.length} 项权重合计为 ${normalized.toFixed(4)}%`,
          message: '权重汇总可能遗漏、重复或录入错误。',
          suggestion: '核对该权重列的适用范围和合计公式。', ruleRef: '自动化检查/权重合计',
        }));
      }
    });
  });
  return findings;
}

export function inspectWorkbook(bytes: Buffer): { findings: AiReviewFinding[] } {
  const workbook = XLSX.read(bytes, { type: 'buffer', cellFormula: true, cellText: true, cellDates: true });
  const findings: AiReviewFinding[] = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    findings.push(...inspectWeightColumns(sheetName, sheet));
    for (const [address, cell] of Object.entries(sheet)) {
      if (address.startsWith('!') || !cell || typeof cell !== 'object') continue;
      const value = String(cell.v ?? '').trim();
      if (ERROR_VALUES.has(value)) {
        findings.push(finding({
          severity: 'error', targetType: 'calculation', title: 'Excel 单元格存在公式错误',
          location: `${sheetName}!${address}`, evidence: value,
          message: `单元格当前结果为 ${value}，测算结果可能不完整。`,
          suggestion: '检查该单元格公式、引用范围和参与计算的数据。', ruleRef: '自动化检查/公式错误值',
        }));
      }
      if (typeof cell.f === 'string') {
        if (/\[[^\]]+\]/.test(cell.f)) {
          findings.push(finding({
            severity: 'review', targetType: 'calculation', title: 'Excel 公式引用外部工作簿',
            location: `${sheetName}!${address}`, evidence: `=${cell.f}`,
            message: '该公式依赖项目文件之外的工作簿，提交后可能无法复核或更新。',
            suggestion: '确认外部链接有效，并考虑将必要数据固化到当前测算表。', ruleRef: '自动化检查/外部链接',
          }));
        }
        for (const referenced of referencedSheets(cell.f)) {
          if (!workbook.SheetNames.includes(referenced)) {
            findings.push(finding({
              severity: 'error', targetType: 'calculation', title: 'Excel 公式引用不存在的工作表',
              location: `${sheetName}!${address}`, evidence: `=${cell.f}`,
              message: `公式引用了不存在的工作表“${referenced}”。`,
              suggestion: '修正工作表名称或恢复被删除的工作表。', ruleRef: '自动化检查/跨表引用',
            }));
          }
        }
        if (!cell.f.includes('!') && typeof cell.v === 'number') {
          const recalculated = simpleFormulaValue(sheet, cell.f);
          const tolerance = Math.max(0.01, Math.abs(cell.v) * 0.0001);
          if (recalculated !== null && Math.abs(recalculated - cell.v) > tolerance) {
            findings.push(finding({
              severity: 'error', targetType: 'calculation', title: 'Excel 简单公式复算结果不一致',
              location: `${sheetName}!${address}`, evidence: `公式 =${cell.f}；文件结果 ${cell.v}；复算结果 ${recalculated}`,
              message: '可独立复算的四则运算或 SUM 公式与文件保存结果不一致。',
              suggestion: '在 Excel 中重新计算并核对公式引用、缓存结果和取整规则。', ruleRef: '自动化检查/简单公式复算',
            }));
          }
        }
      }
    }
  }
  return { findings };
}

function tokenize(expression: string): string[] | null {
  const normalized = expression.replace(/[，,]/g, '').replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s+/g, '');
  if (!/^[\d.+\-*/()%]+$/.test(normalized)) return null;
  const tokens = normalized.match(/\d+(?:\.\d+)?|[()+\-*/%]/g);
  return tokens && tokens.join('') === normalized ? tokens : null;
}

function calculate(expression: string): number | null {
  const tokens = tokenize(expression);
  if (!tokens) return null;
  let position = 0;
  const parseFactor = (): number => {
    const token = tokens[position++];
    if (token === '(') {
      const value = parseSum();
      if (tokens[position++] !== ')') throw new Error('parenthesis');
      return value;
    }
    if (token === '-') return -parseFactor();
    const value = Number(token);
    if (!Number.isFinite(value)) throw new Error('number');
    return tokens[position] === '%' ? (position++, value / 100) : value;
  };
  const parseProduct = (): number => {
    let value = parseFactor();
    while (tokens[position] === '*' || tokens[position] === '/') {
      const operator = tokens[position++];
      const right = parseFactor();
      value = operator === '*' ? value * right : value / right;
    }
    return value;
  };
  const parseSum = (): number => {
    let value = parseProduct();
    while (tokens[position] === '+' || tokens[position] === '-') {
      const operator = tokens[position++];
      const right = parseProduct();
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  };
  try {
    const value = parseSum();
    return position === tokens.length && Number.isFinite(value) ? value : null;
  } catch { return null; }
}

export async function extractReportText(bytes: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer: bytes });
  return result.value.replace(/\r\n/g, '\n').trim();
}

export function inspectReportArithmetic(text: string): AiReviewFinding[] {
  const findings: AiReviewFinding[] = [];
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    for (const match of line.matchAll(/([\d.,%（）()\s+\-−×xX*÷/]{3,})\s*[=＝]\s*([\d.,]+)/g)) {
      const expression = match[1].replace(/[（）]/g, (value) => value === '（' ? '(' : ')');
      const expected = calculate(expression);
      const actual = Number(match[2].replace(/,/g, ''));
      if (expected === null || !Number.isFinite(actual)) continue;
      const tolerance = Math.max(0.01, Math.abs(actual) * 0.0001);
      if (Math.abs(expected - actual) > tolerance) {
        findings.push(finding({
          severity: 'error', targetType: 'report', title: '报告正文中的明示算式结果不一致',
          location: `报告文本第 ${index + 1} 行`, evidence: match[0].trim(),
          message: `按算式复算约为 ${expected.toFixed(4)}，与正文结果 ${actual} 不一致。`,
          suggestion: '核对算式、单位、取整规则和正文结果。', ruleRef: '自动化检查/正文算式复算',
        }));
      }
    }
  });
  return findings;
}
