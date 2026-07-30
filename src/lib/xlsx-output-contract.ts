import PizZip from 'pizzip';
import * as XLSX from 'xlsx';

import { METHOD_KEYS, type MethodKey } from '@/lib/solution-contract';

export type ContractValue = string | number | boolean | Date | null;

export interface ContractIssue {
  code: string;
  severity: 'error' | 'warning';
  key?: string;
  row?: number;
  message: string;
}

export interface ExtractedBlock {
  key: string;
  label: string;
  source: string;
  rows: ContractValue[][];
}

export interface WorkbookExtraction {
  scalars: Record<string, ContractValue>;
  blocks: Record<string, ExtractedBlock>;
  issues: ContractIssue[];
}

export interface WorkbookPreflight {
  ok: boolean;
  issues: ContractIssue[];
}

export interface WorkbookContractOptions {
  selectedMethods?: MethodKey[];
}

const CONTRACT_SHEET = '_SmartVal';
const HEADER_ALIASES: Record<string, string[]> = {
  key: ['key', '字段标识', '字段键', '标识'],
  type: ['type', '类型', '数据类型'],
  value: ['value', '当前值', '值'],
  range: ['range', '区域', '来源', '取数区域'],
  required: ['required', '必填', '必须'],
  label: ['label', '名称', '显示名称', '字段名称'],
  method: ['method', 'method_key', '所属方法', '估价方法'],
};

function normalizeText(value: unknown): string {
  return value === undefined || value === null ? '' : String(value).trim();
}

function headerIndex(headers: unknown[], name: keyof typeof HEADER_ALIASES): number {
  const aliases = HEADER_ALIASES[name].map((item) => item.toLowerCase());
  return headers.findIndex((value) => aliases.includes(normalizeText(value).toLowerCase()));
}

function asRequired(value: unknown): boolean {
  const normalized = normalizeText(value).toLowerCase();
  return ['1', 'true', 'yes', 'y', '是', '必填'].includes(normalized);
}

function parseMethods(value: unknown): MethodKey[] | null {
  const normalized = normalizeText(value);
  if (!normalized || normalized.toLowerCase() === 'common' || normalized === '公共') return [];
  const methods = normalized.split(/[,;|，；、]/).map((item) => item.trim()).filter(Boolean);
  if (methods.some((method) => !(METHOD_KEYS as readonly string[]).includes(method))) return null;
  return [...new Set(methods)] as MethodKey[];
}

function assertSupportedWorkbook(bytes: Buffer): ContractIssue[] {
  const issues: ContractIssue[] = [];
  try {
    const zip = new PizZip(bytes);
    const names = Object.keys(zip.files);
    if (names.some((name) => /(^|\/)vbaProject\.bin$/i.test(name))) {
      issues.push({ code: 'vba_not_supported', severity: 'error', message: '第一版不支持包含 VBA 的工作簿。' });
    }
    if (names.some((name) => name.startsWith('xl/externalLinks/'))) {
      issues.push({ code: 'external_links_not_supported', severity: 'error', message: '第一版不支持外部工作簿链接。' });
    }
  } catch {
    issues.push({ code: 'invalid_xlsx', severity: 'error', message: '文件不是有效的标准 .xlsx 工作簿。' });
  }
  return issues;
}

function parseRangeReference(reference: string): { sheetName: string; range: string } | null {
  const separator = reference.lastIndexOf('!');
  if (separator <= 0 || separator === reference.length - 1) return null;
  let sheetName = reference.slice(0, separator).trim();
  if (sheetName.startsWith("'") && sheetName.endsWith("'")) {
    sheetName = sheetName.slice(1, -1).replace(/''/g, "'");
  }
  const range = reference.slice(separator + 1).replace(/\$/g, '').trim();
  return sheetName && range ? { sheetName, range } : null;
}

function readRange(workbook: XLSX.WorkBook, reference: string): ContractValue[][] | null {
  const parsed = parseRangeReference(reference);
  if (!parsed) return null;
  const sheet = workbook.Sheets[parsed.sheetName];
  if (!sheet) return null;
  try {
    const bounds = XLSX.utils.decode_range(parsed.range);
    const rows: ContractValue[][] = [];
    for (let row = bounds.s.r; row <= bounds.e.r; row += 1) {
      const values: ContractValue[] = [];
      for (let column = bounds.s.c; column <= bounds.e.c; column += 1) {
        const cell = sheet[XLSX.utils.encode_cell({ r: row, c: column })] as XLSX.CellObject | undefined;
        values.push((cell?.v as ContractValue | undefined) ?? null);
      }
      rows.push(values);
    }
    return rows;
  } catch {
    return null;
  }
}

function findNamedRange(workbook: XLSX.WorkBook, key: string): string | null {
  const names = workbook.Workbook?.Names ?? [];
  const match = names.find((item) => item.Name === key && item.Ref && item.Sheet === undefined);
  return match?.Ref ?? null;
}

export function extractWorkbookContract(bytes: Buffer, options: WorkbookContractOptions = {}): WorkbookExtraction {
  const issues = assertSupportedWorkbook(bytes);
  if (issues.some((issue) => issue.code === 'invalid_xlsx')) {
    return { scalars: {}, blocks: {}, issues };
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, { type: 'buffer', cellDates: true, cellFormula: true });
  } catch {
    return {
      scalars: {},
      blocks: {},
      issues: [...issues, { code: 'invalid_xlsx', severity: 'error', message: '无法读取工作簿内容。' }],
    };
  }

  for (const sheet of Object.values(workbook.Sheets)) {
    for (const cell of Object.values(sheet)) {
      if (cell && typeof cell === 'object' && 'f' in cell && typeof cell.f === 'string' && /\[[^\]]+\]/.test(cell.f)) {
        issues.push({ code: 'external_formula_not_supported', severity: 'error', message: '第一版不支持引用外部文件的公式。' });
        break;
      }
    }
  }

  const contractSheet = workbook.Sheets[CONTRACT_SHEET];
  if (!contractSheet) {
    return {
      scalars: {},
      blocks: {},
      issues: [...issues, { code: 'contract_sheet_missing', severity: 'error', message: '缺少 _SmartVal 输出契约 Sheet。' }],
    };
  }

  const rows = XLSX.utils.sheet_to_json<unknown[]>(contractSheet, { header: 1, raw: true, defval: null });
  const headers = rows[0] ?? [];
  const columns = {
    key: headerIndex(headers, 'key'),
    type: headerIndex(headers, 'type'),
    value: headerIndex(headers, 'value'),
    range: headerIndex(headers, 'range'),
    required: headerIndex(headers, 'required'),
    label: headerIndex(headers, 'label'),
    method: headerIndex(headers, 'method'),
  };
  if (columns.key < 0 || columns.type < 0) {
    return {
      scalars: {},
      blocks: {},
      issues: [...issues, { code: 'contract_header_invalid', severity: 'error', message: '_SmartVal 必须包含 key（字段标识）和 type（类型）列。' }],
    };
  }

  const scalars: Record<string, ContractValue> = {};
  const blocks: Record<string, ExtractedBlock> = {};
  const seen = new Set<string>();
  rows.slice(1).forEach((row, index) => {
    const rowNumber = index + 2;
    const key = normalizeText(row[columns.key]);
    if (!key) return;
    if (seen.has(key)) {
      issues.push({ code: 'duplicate_key', severity: 'error', key, row: rowNumber, message: `契约键 ${key} 重复。` });
      return;
    }
    seen.add(key);

    const type = normalizeText(row[columns.type]).toLowerCase();
    const required = columns.required >= 0 && asRequired(row[columns.required]);
    const label = columns.label >= 0 ? normalizeText(row[columns.label]) || key : key;
    const methods = columns.method >= 0 ? parseMethods(row[columns.method]) : [];
    if (methods === null) {
      issues.push({
        code: 'contract_method_invalid',
        severity: 'error',
        key,
        row: rowNumber,
        message: `契约键 ${key} 的所属方法无效。`,
      });
      return;
    }
    const active = !options.selectedMethods
      || methods.length === 0
      || methods.some((method) => options.selectedMethods?.includes(method));
    if (!active) return;
    if (type === 'scalar' || type === '单值' || type === '标量') {
      if (columns.value < 0) {
        issues.push({ code: 'scalar_value_column_missing', severity: 'error', key, row: rowNumber, message: `标量 ${key} 缺少 value（当前值）列。` });
        return;
      }
      const value = (row[columns.value] as ContractValue | undefined) ?? null;
      scalars[key] = value;
      if (required && (value === null || normalizeText(value) === '')) {
        issues.push({ code: 'required_scalar_empty', severity: 'error', key, row: rowNumber, message: `必填标量 ${label} 没有值。` });
      }
      return;
    }

    if (type === 'block' || type === '表格' || type === '区域') {
      const explicitRange = columns.range >= 0 ? normalizeText(row[columns.range]) : '';
      const source = findNamedRange(workbook, key) || explicitRange;
      if (!source) {
        issues.push({ code: 'block_range_missing', severity: 'error', key, row: rowNumber, message: `表格 ${label} 缺少同名命名区域或明确 range。` });
        return;
      }
      const blockRows = readRange(workbook, source);
      if (!blockRows) {
        issues.push({ code: 'block_range_invalid', severity: 'error', key, row: rowNumber, message: `表格 ${label} 的区域 ${source} 无效。` });
        return;
      }
      blocks[key] = { key, label, source, rows: blockRows };
      if (required && blockRows.every((values) => values.every((value) => value === null || normalizeText(value) === ''))) {
        issues.push({ code: 'required_block_empty', severity: 'error', key, row: rowNumber, message: `必填表格 ${label} 没有数据。` });
      }
      return;
    }

    issues.push({ code: 'contract_type_invalid', severity: 'error', key, row: rowNumber, message: `契约键 ${key} 的类型必须是 scalar 或 block。` });
  });

  if (seen.size === 0) {
    issues.push({ code: 'contract_empty', severity: 'error', message: '_SmartVal 输出契约没有定义任何字段。' });
  }
  return { scalars, blocks, issues };
}

export function preflightWorkbook(
  bytes: Buffer,
  options: WorkbookContractOptions = {},
): { extraction: WorkbookExtraction; preflight: WorkbookPreflight } {
  const extraction = extractWorkbookContract(bytes, options);
  return {
    extraction,
    preflight: {
      ok: !extraction.issues.some((issue) => issue.severity === 'error'),
      issues: extraction.issues,
    },
  };
}
