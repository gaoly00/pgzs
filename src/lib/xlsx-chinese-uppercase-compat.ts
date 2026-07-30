import PizZip from 'pizzip';
import {
  DOMParser,
  XMLSerializer,
  type Document as XmlDocument,
  type Element as XmlElement,
} from '@xmldom/xmldom';
import * as XLSX from 'xlsx';

const UPPERCASE_FORMAT_MARKER = '[DBNum2]';
const LOCALE_MARKER = '[$-804]';
const SMARTVAL_MARKER = '__SMARTVAL_RMB__';
const DIGITS = '零壹贰叁肆伍陆柒捌玖';
const POSITION_UNITS = ['仟', '佰', '拾', '亿', '仟', '佰', '拾', '万', '仟', '佰', '拾', '元'] as const;

export interface ChineseUppercaseCompatibilityResult {
  bytes: Buffer;
  convertedCells: number;
}

export interface SmartValCompatibilityRepairResult {
  bytes: Buffer;
  restoredCells: number;
}

function normalizeWorkbookTarget(target: string): string {
  const normalized = target.replace(/\\/g, '/').replace(/^\//, '');
  if (normalized.startsWith('xl/')) return normalized;
  return `xl/${normalized.replace(/^\.\//, '')}`;
}

function workbookSheetPaths(zip: PizZip): Map<string, string> {
  const workbookFile = zip.file('xl/workbook.xml');
  const relationshipsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (!workbookFile || !relationshipsFile) return new Map();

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

function elementChildren(node: XmlElement): XmlElement[] {
  const result: XmlElement[] = [];
  for (let index = 0; index < node.childNodes.length; index += 1) {
    const child = node.childNodes.item(index);
    if (child?.nodeType === 1) result.push(child as XmlElement);
  }
  return result;
}

function firstElement(node: XmlDocument | XmlElement, tagName: string): XmlElement | null {
  return node.getElementsByTagName(tagName).item(0) as XmlElement | null;
}

function formulaText(cell: XmlElement): string {
  return firstElement(cell, 'f')?.textContent ?? '';
}

function cachedValue(cell: XmlElement): string {
  return firstElement(cell, 'v')?.textContent ?? '';
}

function setFormulaAndValue(document: XmlDocument, cell: XmlElement, formula: string, value: string): void {
  let formulaElement = firstElement(cell, 'f');
  if (!formulaElement) {
    formulaElement = document.createElement('f');
    cell.insertBefore(formulaElement, firstElement(cell, 'v'));
  }
  formulaElement.textContent = formula;

  let valueElement = firstElement(cell, 'v');
  if (!valueElement) {
    valueElement = document.createElement('v');
    cell.appendChild(valueElement);
  }
  valueElement.textContent = value;
  cell.setAttribute('t', 'str');
}

function setNumericFormulaAndValue(document: XmlDocument, cell: XmlElement, formula: string, value: number): void {
  let formulaElement = firstElement(cell, 'f');
  if (!formulaElement) {
    formulaElement = document.createElement('f');
    cell.appendChild(formulaElement);
  }
  formulaElement.textContent = formula;

  let valueElement = firstElement(cell, 'v');
  if (!valueElement) {
    valueElement = document.createElement('v');
    cell.appendChild(valueElement);
  }
  valueElement.textContent = Number.isFinite(value) ? String(value) : '0';
  cell.removeAttribute('t');
}

export function toChineseUppercaseRmb(value: number): string {
  if (!Number.isFinite(value)) throw new Error('人民币金额必须是有限数字');
  const negative = value < 0;
  const totalCents = Math.round(Math.abs(value) * 100);
  const integer = Math.floor(totalCents / 100);
  const jiao = Math.floor((totalCents % 100) / 10);
  const fen = totalCents % 10;
  if (integer > 999_999_999_999) throw new Error('人民币金额超过当前支持范围');

  const digits = String(integer).padStart(12, '0').split('').map(Number);
  const tokens: string[] = [];
  for (let index = 0; index < digits.length; index += 1) {
    const digit = digits[index];
    const position = 12 - index;
    const higher = digits.slice(0, index).some((item) => item !== 0);
    const lower = digits.slice(index + 1).some((item) => item !== 0);
    const unit = POSITION_UNITS[index];

    if (position === 1) {
      if (digit > 0) tokens.push(`${DIGITS[digit]}元`);
      else tokens.push(integer === 0 ? '零元' : '元');
      continue;
    }

    if (digit > 0) {
      tokens.push(`${DIGITS[digit]}${unit}`);
      continue;
    }

    if (position === 9 || position === 5) {
      const groupStart = position === 9 ? 0 : 4;
      const groupEnd = position === 9 ? 4 : 8;
      const groupHasValue = digits.slice(groupStart, groupEnd).some((item) => item !== 0);
      if (groupHasValue) tokens.push(`${unit}${lower ? '零' : ''}`);
      else if (higher && lower) tokens.push('零');
      continue;
    }

    if (higher && lower) tokens.push('零');
  }

  let integerText = tokens.join('');
  while (integerText.includes('零零')) integerText = integerText.replace(/零零/g, '零');
  integerText = integer === 0 ? '零元' : integerText.replace(/零(亿|万|元)/g, '$1');
  if (!integerText.endsWith('元')) integerText += '元';

  let fractionText = '';
  if (jiao === 0 && fen === 0) fractionText = '整';
  else {
    if (jiao > 0) fractionText += `${DIGITS[jiao]}角`;
    else if (fen > 0) fractionText += '零';
    if (fen > 0) fractionText += `${DIGITS[fen]}分`;
  }
  return `${negative ? '负' : ''}${integerText}${fractionText}`;
}

function formulaReference(reference: string): string {
  return `$${reference.replace(/\d+$/, '')}$${reference.match(/\d+$/)?.[0] ?? ''}`;
}

function numericCachedValue(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function ensureCell(document: XmlDocument, row: XmlElement, reference: string): XmlElement {
  const existing = elementChildren(row).find((child) => child.tagName === 'c' && child.getAttribute('r') === reference);
  if (existing) return existing;
  const cell = document.createElement('c');
  cell.setAttribute('r', reference);
  const targetColumn = XLSX.utils.decode_cell(reference).c;
  const cells = elementChildren(row).filter((child) => child.tagName === 'c');
  const before = cells.find((candidate) => XLSX.utils.decode_cell(candidate.getAttribute('r') ?? 'A1').c > targetColumn);
  if (before) row.insertBefore(cell, before);
  else row.appendChild(cell);
  return cell;
}

function sumExpression(references: string[]): string {
  return references.length > 0 ? `SUM(${references.join(',')})` : '0';
}

function chineseFormula(input: {
  source: string;
  totalCents: string;
  integer: string;
  digits: string[];
  jiao: string;
  fen: string;
}): string {
  const tokenFormulas = input.digits.map((reference, index) => {
    const position = 12 - index;
    const unit = POSITION_UNITS[index];
    const higher = input.digits.slice(0, index);
    const lower = input.digits.slice(index + 1);
    const digitText = `MID("${DIGITS}",${reference}+1,1)`;
    if (position === 1) {
      return `IF(${reference}>0,${digitText}&"元",IF(${input.integer}=0,"零元","元"))`;
    }
    if (position === 9 || position === 5) {
      const group = position === 9 ? input.digits.slice(0, 4) : input.digits.slice(4, 8);
      return `IF(${reference}>0,${digitText}&"${unit}",IF(${sumExpression(group)}>0,"${unit}"&IF(${sumExpression(lower)}>0,"零",""),IF(AND(${sumExpression(higher)}>0,${sumExpression(lower)}>0),"零","")))`;
    }
    return `IF(${reference}>0,${digitText}&"${unit}",IF(AND(${sumExpression(higher)}>0,${sumExpression(lower)}>0),"零",""))`;
  });
  let normalized = `CONCATENATE(${tokenFormulas.join(',')})`;
  for (let index = 0; index < 5; index += 1) normalized = `SUBSTITUTE(${normalized},"零零","零")`;
  normalized = `IF(${input.integer}=0,"零元",SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(${normalized},"零亿","亿"),"零万","万"),"零元","元"))`;
  const fraction = `IF(AND(${input.jiao}=0,${input.fen}=0),"整",IF(${input.jiao}>0,MID("${DIGITS}",${input.jiao}+1,1)&"角",IF(${input.fen}>0,"零",""))&IF(${input.fen}>0,MID("${DIGITS}",${input.fen}+1,1)&"分",""))`;
  return `IF(${input.source}<0,"负","")&${normalized}&${fraction}`;
}

function uppercaseStyleIndexes(stylesXml: string): Set<number> {
  const document = new DOMParser().parseFromString(stylesXml, 'application/xml');
  const formatIds = new Set<string>();
  const formats = document.getElementsByTagName('numFmt');
  for (let index = 0; index < formats.length; index += 1) {
    const format = formats.item(index) as XmlElement;
    const code = format.getAttribute('formatCode') ?? '';
    if (code.includes(UPPERCASE_FORMAT_MARKER) && code.includes(LOCALE_MARKER)) {
      const id = format.getAttribute('numFmtId');
      if (id) formatIds.add(id);
    }
  }
  const result = new Set<number>();
  const cellXfs = firstElement(document, 'cellXfs');
  if (!cellXfs) return result;
  elementChildren(cellXfs).forEach((style, index) => {
    if (formatIds.has(style.getAttribute('numFmtId') ?? '')) result.add(index);
  });
  return result;
}

function updateDimension(document: XmlDocument, maxColumn: number, maxRow: number): void {
  const dimension = firstElement(document, 'dimension');
  if (!dimension) return;
  const current = dimension.getAttribute('ref') ?? 'A1';
  const start = current.includes(':') ? current.split(':')[0] : 'A1';
  dimension.setAttribute('ref', `${start}:${XLSX.utils.encode_cell({ c: maxColumn, r: Math.max(maxRow - 1, 0) })}`);
}

function hideColumns(document: XmlDocument, worksheet: XmlElement, startColumn: number, endColumn: number): void {
  let columns = firstElement(worksheet, 'cols');
  if (!columns) {
    columns = document.createElement('cols');
    const sheetData = firstElement(worksheet, 'sheetData');
    worksheet.insertBefore(columns, sheetData);
  }
  const column = document.createElement('col');
  column.setAttribute('min', String(startColumn + 1));
  column.setAttribute('max', String(endColumn + 1));
  column.setAttribute('hidden', '1');
  column.setAttribute('width', '0');
  column.setAttribute('customWidth', '1');
  columns.appendChild(column);
}

function findCell(document: XmlDocument, reference: string): XmlElement | null {
  const cells = document.getElementsByTagName('c');
  for (let index = 0; index < cells.length; index += 1) {
    const cell = cells.item(index) as XmlElement;
    if (cell.getAttribute('r') === reference) return cell;
  }
  return null;
}

function directReference(formula: string): { sheetName: string; reference: string } | null {
  const normalized = formula.replace(/^=/, '').trim();
  const match = normalized.match(/^(?:'((?:[^']|'')+)'|([^!]+))!\$?([A-Z]{1,3})\$?(\d+)$/i);
  if (!match) return null;
  return {
    sheetName: (match[1] ?? match[2]).replace(/''/g, "'"),
    reference: `${match[3].toUpperCase()}${match[4]}`,
  };
}

function referencedCachedValue(
  zip: PizZip,
  sheetPaths: Map<string, string>,
  formula: string,
): { value: string; type: string | null } | null {
  const reference = directReference(formula);
  if (!reference) return null;
  const targetPath = sheetPaths.get(reference.sheetName);
  const targetFile = targetPath ? zip.file(targetPath) : null;
  if (!targetFile) return null;
  const targetDocument = new DOMParser().parseFromString(targetFile.asText(), 'application/xml');
  const targetCell = findCell(targetDocument, reference.reference);
  if (!targetCell) return null;
  return {
    value: cachedValue(targetCell),
    type: targetCell.getAttribute('t'),
  };
}

function convertWorksheet(xml: string, styleIndexes: Set<number>): { xml: string; converted: number } {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  const worksheet = document.documentElement;
  if (!worksheet) return { xml, converted: 0 };
  const sheetData = firstElement(worksheet, 'sheetData');
  if (!sheetData) return { xml, converted: 0 };

  const candidates: Array<{ cell: XmlElement; row: XmlElement; reference: string; formula: string; value: number }> = [];
  let maxColumn = 0;
  let maxRow = 1;
  const rows = elementChildren(sheetData).filter((child) => child.tagName === 'row');
  for (const row of rows) {
    const rowNumber = Number(row.getAttribute('r') ?? '1');
    maxRow = Math.max(maxRow, rowNumber);
    for (const cell of elementChildren(row).filter((child) => child.tagName === 'c')) {
      const reference = cell.getAttribute('r') ?? 'A1';
      maxColumn = Math.max(maxColumn, XLSX.utils.decode_cell(reference).c);
      const styleIndex = Number(cell.getAttribute('s') ?? '-1');
      const formula = formulaText(cell);
      if (!styleIndexes.has(styleIndex) || !formula || formula.includes(SMARTVAL_MARKER)) continue;
      candidates.push({
        cell,
        row,
        reference,
        formula,
        value: numericCachedValue(cachedValue(cell)),
      });
    }
  }
  if (candidates.length === 0) return { xml, converted: 0 };

  let helperColumn = maxColumn + 1;
  const helperStart = helperColumn;
  for (const candidate of candidates) {
    const rowNumber = XLSX.utils.decode_cell(candidate.reference).r + 1;
    const helperRefs = Array.from({ length: 18 }, (_, index) => XLSX.utils.encode_cell({ c: helperColumn + index, r: rowNumber - 1 }));
    const absolute = helperRefs.map(formulaReference);
    const [source, totalCents, integer, ...rest] = absolute;
    const digits = rest.slice(0, 12);
    const jiao = rest[12];
    const fen = rest[13];
    const final = rest[14];

    const sourceCell = ensureCell(document, candidate.row, helperRefs[0]);
    setNumericFormulaAndValue(document, sourceCell, candidate.formula, candidate.value);
    const roundedCents = Math.round(Math.abs(candidate.value) * 100);
    setNumericFormulaAndValue(document, ensureCell(document, candidate.row, helperRefs[1]), `ROUND(ABS(${source})*100,0)`, roundedCents);
    setNumericFormulaAndValue(document, ensureCell(document, candidate.row, helperRefs[2]), `INT(${totalCents}/100)`, Math.floor(roundedCents / 100));
    for (let index = 0; index < 12; index += 1) {
      const divisor = 10 ** (11 - index);
      const digitValue = Math.floor(Math.floor(roundedCents / 100) / divisor) % 10;
      setNumericFormulaAndValue(document, ensureCell(document, candidate.row, helperRefs[3 + index]), `MOD(INT(${integer}/${divisor}),10)`, digitValue);
    }
    setNumericFormulaAndValue(document, ensureCell(document, candidate.row, helperRefs[15]), `INT(MOD(${totalCents},100)/10)`, Math.floor((roundedCents % 100) / 10));
    setNumericFormulaAndValue(document, ensureCell(document, candidate.row, helperRefs[16]), `MOD(${totalCents},10)`, roundedCents % 10);
    const resultText = toChineseUppercaseRmb(candidate.value);
    setFormulaAndValue(document, ensureCell(document, candidate.row, helperRefs[17]), chineseFormula({ source, totalCents, integer, digits, jiao, fen }), resultText);
    setFormulaAndValue(document, candidate.cell, `IF(TRUE,${final},"${SMARTVAL_MARKER}")`, resultText);
    helperColumn += 18;
  }

  hideColumns(document, worksheet, helperStart, helperColumn - 1);
  updateDimension(document, helperColumn - 1, maxRow);
  return { xml: new XMLSerializer().serializeToString(document), converted: candidates.length };
}

export function repairSmartValCompatibilityArtifacts(bytes: Buffer): SmartValCompatibilityRepairResult {
  const zip = new PizZip(bytes);
  const sheetPaths = workbookSheetPaths(zip);
  const smartValPath = sheetPaths.get('_SmartVal');
  const smartValFile = smartValPath ? zip.file(smartValPath) : null;
  if (!smartValFile) return { bytes, restoredCells: 0 };

  const document = new DOMParser().parseFromString(smartValFile.asText(), 'application/xml');
  const cells = document.getElementsByTagName('c');
  let restoredCells = 0;

  for (let index = 0; index < cells.length; index += 1) {
    const cell = cells.item(index) as XmlElement;
    const managedFormula = formulaText(cell);
    if (!managedFormula.includes(SMARTVAL_MARKER)) continue;
    const finalReference = managedFormula.match(/IF\(TRUE,\$([A-Z]+)\$(\d+),"__SMARTVAL_RMB__"\)/i);
    if (!finalReference) continue;

    const finalColumn = XLSX.utils.decode_col(finalReference[1]);
    if (finalColumn < 17) continue;
    const sourceReference = `${XLSX.utils.encode_col(finalColumn - 17)}${finalReference[2]}`;
    const sourceCell = findCell(document, sourceReference);
    const sourceFormula = sourceCell ? formulaText(sourceCell) : '';
    if (!sourceFormula) continue;

    const formulaElement = firstElement(cell, 'f');
    if (!formulaElement) continue;
    formulaElement.textContent = sourceFormula;

    const referenced = referencedCachedValue(zip, sheetPaths, sourceFormula);
    if (referenced) {
      let valueElement = firstElement(cell, 'v');
      if (!valueElement) {
        valueElement = document.createElement('v');
        cell.appendChild(valueElement);
      }
      valueElement.textContent = referenced.value;
      if (referenced.type) cell.setAttribute('t', referenced.type);
      else cell.removeAttribute('t');
    }
    restoredCells += 1;
  }

  if (restoredCells === 0) return { bytes, restoredCells: 0 };
  zip.file(smartValPath!, new XMLSerializer().serializeToString(document));
  return {
    bytes: zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }),
    restoredCells,
  };
}

export function applyChineseUppercaseCompatibility(bytes: Buffer): ChineseUppercaseCompatibilityResult {
  const zip = new PizZip(bytes);
  const stylesFile = zip.file('xl/styles.xml');
  if (!stylesFile) return { bytes, convertedCells: 0 };
  const styleIndexes = uppercaseStyleIndexes(stylesFile.asText());
  if (styleIndexes.size === 0) return { bytes, convertedCells: 0 };

  const smartValPath = workbookSheetPaths(zip).get('_SmartVal');
  let convertedCells = 0;
  for (const name of Object.keys(zip.files).filter((item) => /^xl\/worksheets\/sheet\d+\.xml$/.test(item))) {
    if (name === smartValPath) continue;
    const file = zip.file(name);
    if (!file) continue;
    const converted = convertWorksheet(file.asText(), styleIndexes);
    if (converted.converted > 0) {
      zip.file(name, converted.xml);
      convertedCells += converted.converted;
    }
  }
  if (convertedCells === 0) return { bytes, convertedCells: 0 };
  return { bytes: zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }), convertedCells };
}
