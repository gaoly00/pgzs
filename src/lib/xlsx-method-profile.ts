import { DOMParser, XMLSerializer, type Element as XmlElement } from '@xmldom/xmldom';
import PizZip from 'pizzip';
import * as XLSX from 'xlsx';

import { METHOD_KEYS, type MethodKey } from '@/lib/solution-contract';

const CONTRACT_SHEET = '_SmartValMethods';

type SheetState = 'visible' | 'hidden' | 'veryHidden';

interface MethodControl {
  key: MethodKey;
  enableName: string;
  orderName: string;
}

interface SheetRule {
  sheetName: string;
  methods: MethodKey[];
  selectedState: SheetState;
  unselectedState: Exclude<SheetState, 'visible'>;
}

export interface XlsxMethodContract {
  supportedMethods: MethodKey[];
  controls: MethodControl[];
  sheetRules: SheetRule[];
}

export interface CompiledXlsxMethodProfile {
  bytes: Buffer;
  supportedMethods: MethodKey[];
  selectedMethods: MethodKey[];
  sheetStates: Record<string, SheetState>;
}

export class XlsxMethodProfileError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'XlsxMethodProfileError';
  }
}

const HEADER_ALIASES = {
  methodKey: ['method_key', 'method', '方法标识', '所属方法'],
  enableName: ['enable_name', 'enable', '启用命名', '启用开关'],
  orderName: ['order_name', 'order', '顺序命名', '方法顺序'],
  sheetName: ['sheet_name', 'sheet', '工作表名称', '工作表'],
  selectedState: ['selected_state', 'selected', '选中时状态'],
  unselectedState: ['unselected_state', 'unselected', '未选中时状态'],
} as const;

function normalizeText(value: unknown): string {
  return value === undefined || value === null ? '' : String(value).trim();
}

function headerIndex(headers: unknown[], key: keyof typeof HEADER_ALIASES): number {
  const aliases = HEADER_ALIASES[key].map((item) => item.toLowerCase());
  return headers.findIndex((value) => aliases.includes(normalizeText(value).toLowerCase()));
}

function isMethodKey(value: string): value is MethodKey {
  return (METHOD_KEYS as readonly string[]).includes(value);
}

function parseSheetState(value: unknown, fallback: SheetState): SheetState {
  const normalized = normalizeText(value);
  if (!normalized) return fallback;
  if (normalized === 'visible' || normalized === 'hidden' || normalized === 'veryHidden') return normalized;
  throw new XlsxMethodProfileError(
    'method_contract_state_invalid',
    `工作表状态 ${normalized} 无效，只能填写 visible、hidden 或 veryHidden。`,
  );
}

function normalizeWorkbookTarget(target: string): string {
  const normalized = target.replace(/\\/g, '/').replace(/^\//, '');
  if (normalized.startsWith('xl/')) return normalized;
  return `xl/${normalized.replace(/^\.\//, '')}`;
}

function workbookSheetPaths(zip: PizZip): Map<string, string> {
  const workbookFile = zip.file('xl/workbook.xml');
  const relationshipsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (!workbookFile || !relationshipsFile) {
    throw new XlsxMethodProfileError('invalid_xlsx', 'Excel 母版缺少工作簿定义文件。');
  }

  const relationships = new Map<string, string>();
  const relationshipsDocument = new DOMParser().parseFromString(relationshipsFile.asText(), 'application/xml');
  const relationshipNodes = relationshipsDocument.getElementsByTagName('Relationship');
  for (let index = 0; index < relationshipNodes.length; index += 1) {
    const relationship = relationshipNodes.item(index) as XmlElement;
    const id = relationship.getAttribute('Id');
    const target = relationship.getAttribute('Target');
    if (id && target) relationships.set(id, normalizeWorkbookTarget(target));
  }

  const result = new Map<string, string>();
  const workbookDocument = new DOMParser().parseFromString(workbookFile.asText(), 'application/xml');
  const sheetNodes = workbookDocument.getElementsByTagName('sheet');
  for (let index = 0; index < sheetNodes.length; index += 1) {
    const sheet = sheetNodes.item(index) as XmlElement;
    const name = sheet.getAttribute('name');
    const relationshipId = sheet.getAttribute('r:id');
    const target = relationshipId ? relationships.get(relationshipId) : undefined;
    if (name && target) result.set(name, target);
  }
  return result;
}

function parseSingleCellReference(reference: string): { sheetName: string; cell: string } | null {
  const normalized = reference.replace(/^=/, '').trim();
  const separator = normalized.lastIndexOf('!');
  if (separator <= 0) return null;
  let sheetName = normalized.slice(0, separator).trim();
  if (sheetName.startsWith("'") && sheetName.endsWith("'")) {
    sheetName = sheetName.slice(1, -1).replace(/''/g, "'");
  }
  const cell = normalized.slice(separator + 1).replace(/\$/g, '').trim().toUpperCase();
  if (!/^[A-Z]{1,3}[1-9][0-9]*$/.test(cell)) return null;
  return { sheetName, cell };
}

function globalNamedCells(workbook: XLSX.WorkBook): Map<string, { sheetName: string; cell: string }> {
  const result = new Map<string, { sheetName: string; cell: string }>();
  for (const entry of workbook.Workbook?.Names ?? []) {
    if (!entry.Name || !entry.Ref || entry.Sheet !== undefined) continue;
    const target = parseSingleCellReference(entry.Ref);
    if (target) result.set(entry.Name, target);
  }
  return result;
}

export function parseXlsxMethodContract(bytes: Buffer): XlsxMethodContract {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, { type: 'buffer', cellFormula: true });
  } catch {
    throw new XlsxMethodProfileError('invalid_xlsx', '文件不是有效的标准 .xlsx 工作簿。');
  }

  const contractSheet = workbook.Sheets[CONTRACT_SHEET];
  if (!contractSheet) {
    throw new XlsxMethodProfileError(
      'method_contract_missing',
      `Excel 母版缺少 ${CONTRACT_SHEET} 方法配置表。`,
    );
  }

  const rows = XLSX.utils.sheet_to_json<unknown[]>(contractSheet, { header: 1, raw: true, defval: null });
  const headers = rows[0] ?? [];
  const columns = {
    methodKey: headerIndex(headers, 'methodKey'),
    enableName: headerIndex(headers, 'enableName'),
    orderName: headerIndex(headers, 'orderName'),
    sheetName: headerIndex(headers, 'sheetName'),
    selectedState: headerIndex(headers, 'selectedState'),
    unselectedState: headerIndex(headers, 'unselectedState'),
  };
  if (columns.methodKey < 0 || columns.enableName < 0 || columns.orderName < 0 || columns.sheetName < 0) {
    throw new XlsxMethodProfileError(
      'method_contract_header_invalid',
      `${CONTRACT_SHEET} 必须包含 method_key、enable_name、order_name 和 sheet_name 四列。`,
    );
  }

  const namedCells = globalNamedCells(workbook);
  const controls = new Map<MethodKey, MethodControl>();
  const declaredMethods = new Set<MethodKey>();
  const sheetRules = new Map<string, SheetRule>();
  for (let index = 1; index < rows.length; index += 1) {
    const row = rows[index];
    const rowNumber = index + 1;
    const methodValue = normalizeText(row[columns.methodKey]);
    if (!methodValue && row.every((value) => !normalizeText(value))) continue;
    if (!isMethodKey(methodValue)) {
      throw new XlsxMethodProfileError(
        'method_contract_method_invalid',
        `${CONTRACT_SHEET} 第 ${rowNumber} 行的方法标识 ${methodValue || '为空'} 无效。`,
      );
    }
    declaredMethods.add(methodValue);

    const enableName = normalizeText(row[columns.enableName]);
    const orderName = normalizeText(row[columns.orderName]);
    if ((enableName && !orderName) || (!enableName && orderName)) {
      throw new XlsxMethodProfileError(
        'method_contract_control_missing',
        `${CONTRACT_SHEET} 第 ${rowNumber} 行的启用命名和顺序命名必须同时填写，附属工作表行可以同时留空。`,
      );
    }
    if (enableName && enableName === orderName) {
      throw new XlsxMethodProfileError(
        'method_contract_control_conflict',
        `${CONTRACT_SHEET} 第 ${rowNumber} 行的启用和顺序必须使用不同命名单元格。`,
      );
    }
    if (enableName && orderName) {
      if (!namedCells.has(enableName) || !namedCells.has(orderName)) {
        throw new XlsxMethodProfileError(
          'method_contract_name_missing',
          `${CONTRACT_SHEET} 第 ${rowNumber} 行引用的命名单元格不存在或不是单一全局单元格。`,
        );
      }
      for (const name of [enableName, orderName]) {
        const target = namedCells.get(name)!;
        const controlCell = workbook.Sheets[target.sheetName]?.[target.cell] as XLSX.CellObject | undefined;
        if (controlCell?.f) {
          throw new XlsxMethodProfileError(
            'method_contract_control_formula',
            `命名单元格 ${name} 必须是普通数值单元格，不能包含公式。`,
          );
        }
      }

      const existingControl = controls.get(methodValue);
      if (existingControl && (existingControl.enableName !== enableName || existingControl.orderName !== orderName)) {
        throw new XlsxMethodProfileError(
          'method_contract_control_conflict',
          `方法 ${methodValue} 在不同配置行使用了不一致的启用或顺序命名。`,
        );
      }
      controls.set(methodValue, { key: methodValue, enableName, orderName });
    }

    const sheetName = normalizeText(row[columns.sheetName]);
    if (!sheetName) continue;
    if (!workbook.Sheets[sheetName]) {
      throw new XlsxMethodProfileError(
        'method_contract_sheet_missing',
        `${CONTRACT_SHEET} 第 ${rowNumber} 行引用的工作表 ${sheetName} 不存在。`,
      );
    }
    const selectedState = parseSheetState(
      columns.selectedState >= 0 ? row[columns.selectedState] : null,
      'visible',
    );
    const unselectedState = parseSheetState(
      columns.unselectedState >= 0 ? row[columns.unselectedState] : null,
      'veryHidden',
    );
    if (unselectedState === 'visible') {
      throw new XlsxMethodProfileError(
        'method_contract_unselected_state_invalid',
        `${sheetName} 的未选中状态不能是 visible。`,
      );
    }
    const existingRule = sheetRules.get(sheetName);
    if (existingRule) {
      if (existingRule.selectedState !== selectedState || existingRule.unselectedState !== unselectedState) {
        throw new XlsxMethodProfileError(
          'method_contract_sheet_conflict',
          `工作表 ${sheetName} 的显示规则不一致。`,
        );
      }
      if (!existingRule.methods.includes(methodValue)) existingRule.methods.push(methodValue);
    } else {
      sheetRules.set(sheetName, {
        sheetName,
        methods: [methodValue],
        selectedState,
        unselectedState,
      });
    }
  }

  if (controls.size === 0) {
    throw new XlsxMethodProfileError('method_contract_empty', `${CONTRACT_SHEET} 没有声明任何估价方法。`);
  }
  const missingControls = [...declaredMethods].filter((method) => !controls.has(method));
  if (missingControls.length > 0) {
    throw new XlsxMethodProfileError(
      'method_contract_control_missing',
      `${CONTRACT_SHEET} 中 ${missingControls.join('、')} 缺少主方法行，请至少填写一行启用命名和顺序命名。`,
    );
  }

  const usedNames = new Set<string>();
  const usedTargets = new Set<string>();
  for (const control of controls.values()) {
    for (const name of [control.enableName, control.orderName]) {
      if (usedNames.has(name)) {
        throw new XlsxMethodProfileError('method_contract_name_conflict', `命名单元格 ${name} 被多个方法重复使用。`);
      }
      usedNames.add(name);
      const target = namedCells.get(name)!;
      const targetKey = `${target.sheetName}!${target.cell}`;
      if (usedTargets.has(targetKey)) {
        throw new XlsxMethodProfileError('method_contract_target_conflict', `多个方法控制命名指向同一个单元格 ${targetKey}。`);
      }
      usedTargets.add(targetKey);
    }
  }

  return {
    supportedMethods: METHOD_KEYS.filter((key) => controls.has(key)),
    controls: METHOD_KEYS.flatMap((key) => controls.get(key) ?? []),
    sheetRules: [...sheetRules.values()],
  };
}

function removeElementChildrenByTagName(element: XmlElement, tagName: string): void {
  const nodes = element.getElementsByTagName(tagName);
  while (nodes.length > 0) {
    const node = nodes.item(0);
    if (node?.parentNode === element) element.removeChild(node);
    else break;
  }
}

function setNumericCell(zip: PizZip, sheetPath: string, cellReference: string, value: number): void {
  const file = zip.file(sheetPath);
  if (!file) throw new XlsxMethodProfileError('method_contract_sheet_xml_missing', `缺少工作表文件 ${sheetPath}。`);
  const document = new DOMParser().parseFromString(file.asText(), 'application/xml');
  const sheetData = document.getElementsByTagName('sheetData').item(0) as XmlElement | null;
  if (!sheetData) throw new XlsxMethodProfileError('method_contract_sheet_xml_invalid', `${sheetPath} 缺少 sheetData。`);

  const match = /^([A-Z]{1,3})([1-9][0-9]*)$/.exec(cellReference);
  if (!match) throw new XlsxMethodProfileError('method_contract_cell_invalid', `单元格地址 ${cellReference} 无效。`);
  const rowNumber = match[2];
  let row: XmlElement | null = null;
  const rows = sheetData.getElementsByTagName('row');
  for (let index = 0; index < rows.length; index += 1) {
    const candidate = rows.item(index) as XmlElement;
    if (candidate.getAttribute('r') === rowNumber) {
      row = candidate;
      break;
    }
  }
  if (!row) {
    row = document.createElement('row');
    row.setAttribute('r', rowNumber);
    let inserted = false;
    for (let index = 0; index < rows.length; index += 1) {
      const candidate = rows.item(index) as XmlElement;
      if (Number(candidate.getAttribute('r')) > Number(rowNumber)) {
        sheetData.insertBefore(row, candidate);
        inserted = true;
        break;
      }
    }
    if (!inserted) sheetData.appendChild(row);
  }

  let cell: XmlElement | null = null;
  const cells = row.getElementsByTagName('c');
  for (let index = 0; index < cells.length; index += 1) {
    const candidate = cells.item(index) as XmlElement;
    if (candidate.getAttribute('r')?.toUpperCase() === cellReference) {
      cell = candidate;
      break;
    }
  }
  if (!cell) {
    cell = document.createElement('c');
    cell.setAttribute('r', cellReference);
    const targetColumn = XLSX.utils.decode_cell(cellReference).c;
    let inserted = false;
    for (let index = 0; index < cells.length; index += 1) {
      const candidate = cells.item(index) as XmlElement;
      const reference = candidate.getAttribute('r');
      if (reference && XLSX.utils.decode_cell(reference).c > targetColumn) {
        row.insertBefore(cell, candidate);
        inserted = true;
        break;
      }
    }
    if (!inserted) row.appendChild(cell);
  }

  removeElementChildrenByTagName(cell, 'f');
  removeElementChildrenByTagName(cell, 'is');
  removeElementChildrenByTagName(cell, 'v');
  cell.removeAttribute('t');
  const valueElement = document.createElement('v');
  valueElement.appendChild(document.createTextNode(String(value)));
  cell.appendChild(valueElement);
  zip.file(sheetPath, new XMLSerializer().serializeToString(document));
}

function setWorkbookStates(zip: PizZip, requestedStates: Map<string, SheetState>): Record<string, SheetState> {
  const file = zip.file('xl/workbook.xml');
  if (!file) throw new XlsxMethodProfileError('invalid_xlsx', 'Excel 母版缺少 xl/workbook.xml。');
  const document = new DOMParser().parseFromString(file.asText(), 'application/xml');
  const sheetNodes = document.getElementsByTagName('sheet');
  const resultingStates: Record<string, SheetState> = {};
  let visibleCount = 0;
  let firstVisibleIndex = -1;
  const statesByIndex: SheetState[] = [];
  for (let index = 0; index < sheetNodes.length; index += 1) {
    const sheet = sheetNodes.item(index) as XmlElement;
    const name = sheet.getAttribute('name') ?? '';
    const requested = requestedStates.get(name);
    if (requested === 'visible') sheet.removeAttribute('state');
    else if (requested) sheet.setAttribute('state', requested);
    const state = (sheet.getAttribute('state') as SheetState | null) || 'visible';
    resultingStates[name] = state;
    statesByIndex.push(state);
    if (state === 'visible') {
      visibleCount += 1;
      if (firstVisibleIndex < 0) firstVisibleIndex = index;
    }
  }
  if (visibleCount === 0) {
    throw new XlsxMethodProfileError('method_profile_no_visible_sheet', '方法组合生成后没有可见工作表。');
  }
  const workbookView = document.getElementsByTagName('workbookView').item(0) as XmlElement | null;
  if (workbookView) {
    const activeIndex = Number(workbookView.getAttribute('activeTab') || '0');
    if (statesByIndex[activeIndex] !== 'visible') workbookView.setAttribute('activeTab', String(firstVisibleIndex));
  }

  let calcPr = document.getElementsByTagName('calcPr').item(0) as XmlElement | null;
  if (!calcPr) {
    if (!document.documentElement) {
      throw new XlsxMethodProfileError('invalid_xlsx', 'Excel 母版的 workbook.xml 没有根节点。');
    }
    calcPr = document.createElement('calcPr');
    document.documentElement.appendChild(calcPr);
  }
  calcPr.setAttribute('calcId', '0');
  calcPr.setAttribute('fullCalcOnLoad', '1');
  calcPr.setAttribute('forceFullCalc', '1');
  zip.file('xl/workbook.xml', new XMLSerializer().serializeToString(document));
  return resultingStates;
}

export function compileXlsxMethodProfile(input: {
  templateBytes: Buffer;
  selectedMethods: MethodKey[];
}): CompiledXlsxMethodProfile {
  const contract = parseXlsxMethodContract(input.templateBytes);
  const selectedMethods = [...input.selectedMethods];
  if (selectedMethods.length === 0) {
    throw new XlsxMethodProfileError('method_selection_empty', '至少选择一种估价方法。');
  }
  if (selectedMethods.length > 2) {
    throw new XlsxMethodProfileError('method_selection_too_many', '一个项目最多选择两种估价方法。');
  }
  if (new Set(selectedMethods).size !== selectedMethods.length) {
    throw new XlsxMethodProfileError('method_selection_duplicate', '估价方法不能重复选择。');
  }
  const unsupported = selectedMethods.find((method) => !contract.supportedMethods.includes(method));
  if (unsupported) {
    throw new XlsxMethodProfileError('method_selection_unsupported', `Excel 母版不支持方法 ${unsupported}。`);
  }

  let zip: PizZip;
  try {
    zip = new PizZip(input.templateBytes);
  } catch {
    throw new XlsxMethodProfileError('invalid_xlsx', '文件不是有效的标准 .xlsx 工作簿。');
  }
  const workbook = XLSX.read(input.templateBytes, { type: 'buffer', cellFormula: true });
  const namedCells = globalNamedCells(workbook);
  const sheetPaths = workbookSheetPaths(zip);
  const selectedSet = new Set(selectedMethods);
  for (const control of contract.controls) {
    const enabled = selectedSet.has(control.key);
    const values: Array<[string, number]> = [
      [control.enableName, enabled ? 1 : 0],
      [control.orderName, enabled ? selectedMethods.indexOf(control.key) + 1 : 0],
    ];
    for (const [name, value] of values) {
      const target = namedCells.get(name);
      if (!target) throw new XlsxMethodProfileError('method_contract_name_missing', `找不到命名单元格 ${name}。`);
      const sheetPath = sheetPaths.get(target.sheetName);
      if (!sheetPath) throw new XlsxMethodProfileError('method_contract_sheet_missing', `找不到工作表 ${target.sheetName}。`);
      setNumericCell(zip, sheetPath, target.cell, value);
    }
  }

  const requestedStates = new Map<string, SheetState>();
  for (const rule of contract.sheetRules) {
    requestedStates.set(
      rule.sheetName,
      rule.methods.some((method) => selectedSet.has(method)) ? rule.selectedState : rule.unselectedState,
    );
  }
  requestedStates.set(CONTRACT_SHEET, 'veryHidden');
  const sheetStates = setWorkbookStates(zip, requestedStates);
  return {
    bytes: zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }),
    supportedMethods: contract.supportedMethods,
    selectedMethods,
    sheetStates,
  };
}
