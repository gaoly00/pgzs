import { randomUUID } from 'crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import path from 'path';
import Docxtemplater from 'docxtemplater';
import PizZip from 'pizzip';
import {
  DOMParser,
  XMLSerializer,
  type Document as XmlDocument,
  type Element as XmlElement,
  type Node as XmlNode,
} from '@xmldom/xmldom';

import type { ContractValue, ExtractedBlock, WorkbookExtraction, WorkbookPreflight } from '@/lib/xlsx-output-contract';
import { METHOD_REGION_TAG_PREFIX } from '@/lib/docx-method-profile';
import { sha256 } from '@/lib/solution-file-store';

const DOCUMENT_ROOT = path.join(process.cwd(), 'data', 'documents');
const MANAGED_TAG_PREFIX = 'smartval:';

export interface ReportDraftDescriptor {
  id: string;
  path: string;
  createdAt: string;
  contentVersionIds: string[];
  sourceHashes: { calculation: string; template: string; content: string };
  preflight: WorkbookPreflight;
}

function xmlEscape(value: ContractValue): string {
  if (value === null) return '';
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function tableCell(value: ContractValue, header: boolean): string {
  return `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr><w:r>${header ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${xmlEscape(value)}</w:t></w:r></w:p></w:tc>`;
}

function nativeWordTable(block: ExtractedBlock): string {
  const rows = block.rows.length > 0 ? block.rows : [[null]];
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="808080"/><w:left w:val="single" w:sz="4" w:color="808080"/><w:bottom w:val="single" w:sz="4" w:color="808080"/><w:right w:val="single" w:sz="4" w:color="808080"/><w:insideH w:val="single" w:sz="4" w:color="BFBFBF"/><w:insideV w:val="single" w:sz="4" w:color="BFBFBF"/></w:tblBorders></w:tblPr>${rows.map((row, index) => `<w:tr>${row.map((value) => tableCell(value, index === 0)).join('')}</w:tr>`).join('')}</w:tbl>`;
}

function paragraphText(xml: string): string {
  return Array.from(xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g))
    .map((match) => match[1])
    .join('')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

function managedTag(key: string): string {
  return `${MANAGED_TAG_PREFIX}${key}`;
}

function managedWrapper(key: string, content: string): string {
  return `<w:sdt><w:sdtPr><w:alias w:val="SmartVal ${xmlEscape(key)}"/><w:tag w:val="${xmlEscape(managedTag(key))}"/></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`;
}

function injectNativeTables(zip: PizZip, blocks: Record<string, ExtractedBlock>): void {
  const file = zip.file('word/document.xml');
  if (!file) throw new Error('Word 模板缺少 word/document.xml');
  let xml = file.asText();
  const used = new Set<string>();
  xml = xml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, (paragraph) => {
    const match = paragraphText(paragraph).match(/^\{\{([A-Za-z0-9_.-]+)\}\}$/);
    if (!match || !blocks[match[1]]) return paragraph;
    used.add(match[1]);
    return managedWrapper(match[1], nativeWordTable(blocks[match[1]]));
  });
  const missing = Object.keys(blocks).filter((key) => !used.has(key));
  if (missing.length > 0) {
    throw new Error(`Word 模板缺少表格占位符：${missing.map((key) => `{{${key}}}`).join('、')}`);
  }
  zip.file('word/document.xml', xml);
}

function closestRun(node: XmlNode): XmlElement | null {
  let current: XmlNode | null = node;
  while (current) {
    if (current.nodeType === 1 && (current as XmlElement).tagName === 'w:r') return current as XmlElement;
    current = current.parentNode;
  }
  return null;
}

function isInsideManagedControl(node: XmlNode): boolean {
  let current: XmlNode | null = node.parentNode;
  while (current) {
    if (current.nodeType === 1 && (current as XmlElement).tagName === 'w:sdt') {
      const tags = (current as XmlElement).getElementsByTagName('w:tag');
      const value = tags.length > 0 ? (tags.item(0) as XmlElement).getAttribute('w:val') ?? '' : '';
      return value.startsWith(MANAGED_TAG_PREFIX);
    }
    current = current.parentNode;
  }
  return false;
}

function wrapManagedInlinePlaceholders(zip: PizZip, keys: string[]): void {
  const file = zip.file('word/document.xml');
  if (!file) throw new Error('Word 模板缺少 word/document.xml');
  const document = new DOMParser().parseFromString(file.asText(), 'application/xml');
  const allowed = new Set(keys);
  const texts = document.getElementsByTagName('w:t');
  const targets: Array<{ run: XmlElement; key: string }> = [];

  for (let index = 0; index < texts.length; index += 1) {
    const text = texts.item(index) as XmlElement;
    const matches = [...(text.textContent ?? '').matchAll(/\{\{([A-Za-z][A-Za-z0-9_]*)\}\}/g)]
      .map((match) => match[1])
      .filter((key) => allowed.has(key));
    if (matches.length === 0) continue;
    const unique = [...new Set(matches)];
    if (unique.length > 1) throw new Error('同一个 Word 文字块不能包含多个 SmartVal 占位符');
    const run = closestRun(text);
    if (!run || isInsideManagedControl(run)) continue;
    targets.push({ run, key: unique[0] });
  }

  for (const { run, key } of targets) {
    const parent = run.parentNode;
    if (!parent) continue;
    const control = document.createElement('w:sdt');
    const properties = document.createElement('w:sdtPr');
    const alias = document.createElement('w:alias');
    alias.setAttribute('w:val', `SmartVal ${key}`);
    const tag = document.createElement('w:tag');
    tag.setAttribute('w:val', managedTag(key));
    const content = document.createElement('w:sdtContent');
    properties.appendChild(alias);
    properties.appendChild(tag);
    control.appendChild(properties);
    control.appendChild(content);
    parent.insertBefore(control, run);
    parent.removeChild(run);
    content.appendChild(run);
  }

  zip.file('word/document.xml', new XMLSerializer().serializeToString(document));
}

function scalarTemplateData(
  extraction: WorkbookExtraction,
  content: Record<string, string>,
): Record<string, ContractValue | string> {
  return { ...extraction.scalars, ...content };
}

function documentText(zip: PizZip): string {
  return zip.file('word/document.xml')?.asText()
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>/g, '\n')
    .replace(/<[^>]+>/g, '') ?? '';
}

function assertTemplateDataComplete(zip: PizZip, data: Record<string, ContractValue | string>): void {
  const placeholders = [...documentText(zip).matchAll(/\{\{([A-Za-z][A-Za-z0-9_]*)\}\}/g)]
    .map((match) => match[1]);
  const missing = [...new Set(placeholders.filter((key) => !(key in data)))];
  if (missing.length > 0) {
    throw new Error(`Word 模板存在未提供数据的占位符：${missing.map((key) => `{{${key}}}`).join('、')}`);
  }
}

export function composeEditableReport(input: {
  templateBytes: Buffer;
  extraction: WorkbookExtraction;
  content?: Record<string, string>;
}): Buffer {
  const zip = new PizZip(input.templateBytes);
  injectNativeTables(zip, input.extraction.blocks);
  const data = scalarTemplateData(input.extraction, input.content ?? {});
  assertTemplateDataComplete(zip, data);
  wrapManagedInlinePlaceholders(zip, Object.keys(data));
  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: '{{', end: '}}' },
    nullGetter: () => '',
  });
  doc.render(data);
  return doc.getZip().generate({ type: 'nodebuffer' });
}

function managedControls(document: XmlDocument): Map<string, XmlElement> {
  const result = new Map<string, XmlElement>();
  const controls = document.getElementsByTagName('w:sdt');
  for (let index = 0; index < controls.length; index += 1) {
    const control = controls.item(index) as XmlElement;
    const tags = control.getElementsByTagName('w:tag');
    if (tags.length === 0) continue;
    const value = (tags.item(0) as XmlElement).getAttribute('w:val') ?? '';
    if (!value.startsWith(MANAGED_TAG_PREFIX)) continue;
    result.set(value.slice(MANAGED_TAG_PREFIX.length), control);
  }
  return result;
}

function contentElement(control: XmlElement): XmlElement | null {
  return control.getElementsByTagName('w:sdtContent').item(0) as XmlElement | null;
}

interface MethodRegion {
  active: boolean;
  control: XmlElement;
  content: XmlElement;
  tag: XmlElement;
}

function methodRegions(document: XmlDocument): Map<string, MethodRegion> {
  const result = new Map<string, MethodRegion>();
  const controls = document.getElementsByTagName('w:sdt');
  for (let index = 0; index < controls.length; index += 1) {
    const control = controls.item(index) as XmlElement;
    const tags = control.getElementsByTagName('w:tag');
    if (tags.length === 0) continue;
    const tag = tags.item(0) as XmlElement;
    const value = tag.getAttribute('w:val') ?? '';
    if (!value.startsWith(METHOD_REGION_TAG_PREFIX)) continue;
    const match = value.slice(METHOD_REGION_TAG_PREFIX.length).match(/^(.+):([01])$/);
    if (!match) continue;
    let content = contentElement(control);
    if (!content) {
      content = document.createElement('w:sdtContent');
      control.appendChild(content);
    }
    result.set(match[1], {
      active: match[2] === '1',
      control,
      content,
      tag,
    });
  }
  return result;
}

function replaceRegionContent(
  target: XmlElement,
  source: XmlElement,
  targetDocument: XmlDocument,
): void {
  while (target.firstChild) target.removeChild(target.firstChild);
  for (let child = source.firstChild; child; child = child.nextSibling) {
    target.appendChild(targetDocument.importNode(child, true));
  }
}

export function hasManagedReportRegions(bytes: Buffer): boolean {
  const xml = new PizZip(bytes).file('word/document.xml')?.asText();
  return Boolean(
    xml?.includes(`w:val="${MANAGED_TAG_PREFIX}`)
    || xml?.includes(`w:val="${METHOD_REGION_TAG_PREFIX}`),
  );
}

export function refreshManagedReport(input: {
  currentReportBytes: Buffer;
  renderedReportBytes: Buffer;
}): Buffer {
  const currentZip = new PizZip(input.currentReportBytes);
  const renderedZip = new PizZip(input.renderedReportBytes);
  const currentFile = currentZip.file('word/document.xml');
  const renderedFile = renderedZip.file('word/document.xml');
  if (!currentFile || !renderedFile) throw new Error('报告文件缺少 word/document.xml');

  const parser = new DOMParser();
  const currentDocument = parser.parseFromString(currentFile.asText(), 'application/xml');
  const renderedDocument = parser.parseFromString(renderedFile.asText(), 'application/xml');
  const currentMethodRegions = methodRegions(currentDocument);
  const freshMethodRegions = methodRegions(renderedDocument);

  if (freshMethodRegions.size > 0) {
    if (currentMethodRegions.size === 0) {
      throw new Error('当前报告使用旧版方法章节结构，无法安全保留手工修改并增减章节，请重新套用模板');
    }
    const missingRegions = [...freshMethodRegions.keys()].filter((key) => !currentMethodRegions.has(key));
    if (missingRegions.length > 0) {
      throw new Error('当前报告的方法章节标记不完整，请重新套用模板');
    }
    for (const [key, freshRegion] of freshMethodRegions) {
      const currentRegion = currentMethodRegions.get(key)!;
      if (freshRegion.active !== currentRegion.active) {
        replaceRegionContent(currentRegion.content, freshRegion.content, currentDocument);
      }
      currentRegion.tag.setAttribute(
        'w:val',
        `${METHOD_REGION_TAG_PREFIX}${key}:${freshRegion.active ? '1' : '0'}`,
      );
    }
  }

  const current = managedControls(currentDocument);
  const fresh = managedControls(renderedDocument);
  if (current.size === 0 && fresh.size > 0) {
    throw new Error('当前报告还没有 SmartVal 数据标记，请先重新套用模板');
  }

  const missing = [...fresh.keys()].filter((key) => !current.has(key));
  if (missing.length > 0) {
    throw new Error(`当前报告缺少可刷新字段：${missing.join('、')}，请重新套用模板`);
  }

  for (const [key, freshControl] of fresh) {
    const targetContent = contentElement(current.get(key)!);
    const sourceContent = contentElement(freshControl);
    if (!targetContent || !sourceContent) continue;
    replaceRegionContent(targetContent, sourceContent, currentDocument);
  }

  currentZip.file('word/document.xml', new XMLSerializer().serializeToString(currentDocument));
  return currentZip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export function createReportDraft(input: {
  tenantId: string;
  projectId: string;
  templateBytes: Buffer;
  calculationBytes: Buffer;
  extraction: WorkbookExtraction;
  preflight: WorkbookPreflight;
  content?: Record<string, string>;
  contentVersionIds?: string[];
}): ReportDraftDescriptor {
  if (!input.preflight.ok) throw new Error('测算工作簿预检未通过，不能生成报告草稿');
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const dir = path.join(DOCUMENT_ROOT, input.tenantId, input.projectId, 'Generated', 'ReportDrafts');
  mkdirSync(dir, { recursive: true });
  const output = composeEditableReport({
    templateBytes: input.templateBytes,
    extraction: input.extraction,
    content: input.content,
  });
  const filePath = path.join(dir, `${id}.docx`);
  writeFileSync(filePath, output, { flag: 'wx' });
  const descriptor: ReportDraftDescriptor = {
    id,
    path: path.relative(process.cwd(), filePath).replace(/\\/g, '/'),
    createdAt,
    contentVersionIds: [...(input.contentVersionIds ?? [])],
    sourceHashes: {
      calculation: sha256(input.calculationBytes),
      template: sha256(input.templateBytes),
      content: sha256(Buffer.from(JSON.stringify(input.content ?? {}))),
    },
    preflight: input.preflight,
  };
  writeFileSync(`${filePath}.json`, JSON.stringify(descriptor, null, 2), { flag: 'wx' });
  return descriptor;
}

export function listReportDrafts(tenantId: string, projectId: string): ReportDraftDescriptor[] {
  const dir = path.join(DOCUMENT_ROOT, tenantId, projectId, 'Generated', 'ReportDrafts');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.docx.json'))
    .map((name) => {
      const draft = JSON.parse(readFileSync(path.join(dir, name), 'utf8')) as ReportDraftDescriptor;
      return { ...draft, contentVersionIds: draft.contentVersionIds ?? [] };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function readReportDraft(tenantId: string, projectId: string, draftId: string): Buffer {
  if (!/^[0-9a-f-]{36}$/i.test(draftId)) throw new Error('草稿标识无效');
  return readFileSync(path.join(DOCUMENT_ROOT, tenantId, projectId, 'Generated', 'ReportDrafts', `${draftId}.docx`));
}

export function readReportDraftDescriptor(
  tenantId: string,
  projectId: string,
  draftId: string,
): ReportDraftDescriptor {
  if (!/^[0-9a-f-]{36}$/i.test(draftId)) throw new Error('草稿标识无效');
  const filePath = path.join(DOCUMENT_ROOT, tenantId, projectId, 'Generated', 'ReportDrafts', `${draftId}.docx.json`);
  const descriptor = JSON.parse(readFileSync(filePath, 'utf8')) as ReportDraftDescriptor;
  if (descriptor.id !== draftId) throw new Error('草稿元数据不一致');
  return { ...descriptor, contentVersionIds: descriptor.contentVersionIds ?? [] };
}
