import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import path from 'path';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import Docxtemplater from 'docxtemplater';
import PizZip from 'pizzip';
import type { SharedProject } from '@/types/shared';
import { getDb } from '@/lib/db/index';
import { buildReportData } from '@/lib/report-data';

const DOCUMENT_ROOT = path.join(process.cwd(), 'data', 'documents');
const WORD_TEMPLATE_ROOT = path.join(process.cwd(), 'data', 'templates', 'word');
const DEFAULT_TENANT_FOLDER = 'default';

function getProjectDocumentDir(projectId: string): string {
  return path.join(DOCUMENT_ROOT, DEFAULT_TENANT_FOLDER, projectId);
}

export function getOnlyOfficeReportPath(projectId: string): string {
  return path.join(getProjectDocumentDir(projectId), 'report.docx');
}

function getOnlyOfficeReportMetaPath(projectId: string): string {
  return path.join(getProjectDocumentDir(projectId), 'report.meta.json');
}

export function getOnlyOfficeGeneratedDir(projectId: string): string {
  return path.join(getProjectDocumentDir(projectId), 'Generated');
}

export function getOnlyOfficeVersionsDir(projectId: string): string {
  return path.join(getProjectDocumentDir(projectId), 'Versions');
}

export function getOnlyOfficeTemplatesDir(projectId: string): string {
  return path.join(getProjectDocumentDir(projectId), 'Templates');
}

function ensureProjectDocumentDirs(projectId: string): void {
  mkdirSync(getProjectDocumentDir(projectId), { recursive: true });
  mkdirSync(getOnlyOfficeGeneratedDir(projectId), { recursive: true });
  mkdirSync(getOnlyOfficeVersionsDir(projectId), { recursive: true });
  mkdirSync(getOnlyOfficeTemplatesDir(projectId), { recursive: true });
}

function bufferToArrayBuffer(buffer: Buffer): ArrayBuffer {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}

export function hasOnlyOfficeMainReport(projectId: string): boolean {
  return existsSync(getOnlyOfficeReportPath(projectId));
}

export function readOnlyOfficeReport(projectId: string): Buffer {
  return readFileSync(getOnlyOfficeReportPath(projectId));
}

export function readOnlyOfficeReportBody(projectId: string): ArrayBuffer {
  return bufferToArrayBuffer(readOnlyOfficeReport(projectId));
}

export function writeOnlyOfficeReport(projectId: string, bytes: Buffer): void {
  ensureProjectDocumentDirs(projectId);
  writeFileSync(getOnlyOfficeReportPath(projectId), bytes);
}

function pickReportValue(flat: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = flat[key];
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return String(value);
    }
  }
  return '—';
}

export class WordTemplateRenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WordTemplateRenderError';
  }
}

interface WordTemplateRow {
  id: string;
  tenant_id: string | null;
  template_type: string;
  uploaded_at: string;
}

function normalizeTemplateType(value?: string | null): string {
  if (value === 'market_value') return 'market-value';
  if (value === 'market_rent') return 'rent-evaluation';
  if (value === 'tax_assessment') return 'land-value-added-tax';
  if (value === 'real-estate' || value === 'land') return 'market-value';
  return value || 'market-value';
}

function getProjectTemplateType(project: SharedProject): string {
  return normalizeTemplateType(project.projectType);
}

interface OnlyOfficeReportMeta {
  templateType: string;
  projectType: string;
  generatedAt: string;
}

export interface OnlyOfficeTemplateDecision {
  needsDecision: boolean;
  reason: 'none' | 'mismatch' | 'unknown';
  currentTemplateType: string;
  reportTemplateType: string | null;
}

function readOnlyOfficeReportMeta(projectId: string): OnlyOfficeReportMeta | null {
  const metaPath = getOnlyOfficeReportMetaPath(projectId);
  if (!existsSync(metaPath)) return null;

  try {
    const parsed = JSON.parse(readFileSync(metaPath, 'utf-8')) as Partial<OnlyOfficeReportMeta>;
    if (!parsed.templateType) return null;
    return {
      templateType: normalizeTemplateType(parsed.templateType),
      projectType: normalizeTemplateType(parsed.projectType),
      generatedAt: parsed.generatedAt || '',
    };
  } catch {
    return null;
  }
}

function writeOnlyOfficeReportMeta(project: SharedProject): void {
  const meta: OnlyOfficeReportMeta = {
    templateType: getProjectTemplateType(project),
    projectType: normalizeTemplateType(project.projectType),
    generatedAt: new Date().toISOString(),
  };
  writeFileSync(getOnlyOfficeReportMetaPath(project.id), JSON.stringify(meta, null, 2), 'utf-8');
}

export function getOnlyOfficeTemplateDecision(project: SharedProject): OnlyOfficeTemplateDecision {
  const currentTemplateType = getProjectTemplateType(project);
  if (!hasOnlyOfficeMainReport(project.id)) {
    return { needsDecision: false, reason: 'none', currentTemplateType, reportTemplateType: null };
  }

  const meta = readOnlyOfficeReportMeta(project.id);
  if (!meta) {
    return { needsDecision: true, reason: 'unknown', currentTemplateType, reportTemplateType: null };
  }

  const reportTemplateType = normalizeTemplateType(meta.templateType);
  return {
    needsDecision: reportTemplateType !== currentTemplateType,
    reason: reportTemplateType !== currentTemplateType ? 'mismatch' : 'none',
    currentTemplateType,
    reportTemplateType,
  };
}

function findWordTemplatePath(project: SharedProject): string | null {
  const db = getDb();
  const templateType = getProjectTemplateType(project);
  const legacyTypes: Record<string, string[]> = {
    'market-value': ['market-value', 'market_value'],
    'rent-evaluation': ['rent-evaluation', 'market_rent'],
    'land-value-added-tax': ['land-value-added-tax', 'tax_assessment'],
  };
  const types = legacyTypes[templateType] || [templateType];
  const placeholders = types.map(() => '?').join(', ');
  const row = db.prepare(
    `SELECT id, tenant_id, template_type, uploaded_at FROM word_templates
     WHERE template_type IN (${placeholders})
       AND (tenant_id = ? OR tenant_id IS NULL)
     ORDER BY CASE WHEN tenant_id = ? THEN 0 ELSE 1 END, uploaded_at DESC
     LIMIT 1`,
  ).get(...types, project.tenantId, project.tenantId) as WordTemplateRow | undefined;

  if (!row) return null;
  const templatePath = path.join(WORD_TEMPLATE_ROOT, `${row.id}.docx`);
  return existsSync(templatePath) ? templatePath : null;
}

function buildTemplateData(project: SharedProject): Record<string, string | number | null> {
  const reportData = buildReportData(project);
  const data: Record<string, string | number | null> = {};

  for (const [key, value] of Object.entries(reportData.flat)) {
    data[key] = value;
  }

  data['项目名称'] = pickReportValue(reportData.flat, '项目名称', 'project_name');
  data['项目编号'] = pickReportValue(reportData.flat, '项目编号', 'project_number');
  data['价值时点'] = pickReportValue(reportData.flat, '价值时点', 'valuation_date');
  data['估价对象坐落'] = pickReportValue(reportData.flat, '估价对象坐落', '不动产坐落', '房屋坐落', '土地坐落', 'property_address');
  data['建筑面积'] = pickReportValue(reportData.flat, '建筑面积', 'building_area');
  data['比较法_最终单价'] = pickReportValue(reportData.flat, '比较法_最终单价', 'salesComparison_finalUnitPrice');
  data['比较法_最终总价'] = pickReportValue(reportData.flat, '比较法_最终总价', 'salesComparison_finalTotalPrice');
  data['最终评估单价'] = pickReportValue(reportData.flat, '最终评估单价', 'finalConclusion_unitPrice');
  data['最终评估总价'] = pickReportValue(reportData.flat, '最终评估总价', 'finalConclusion_totalPrice');
  data['最终评估总价_大写'] = pickReportValue(reportData.flat, '最终评估总价_大写');

  return data;
}

function buildTemplateReportBuffer(project: SharedProject): Buffer | null {
  const templatePath = findWordTemplatePath(project);
  if (!templatePath) return null;

  try {
    const templateBuffer = readFileSync(templatePath);
    if (!(templateBuffer.length >= 2 && templateBuffer[0] === 0x50 && templateBuffer[1] === 0x4b)) {
      throw new WordTemplateRenderError('当前业务类型的 Word 模板不是标准 .docx 文件。请删除该模板，并用 Word/WPS 另存为 Word 文档（*.docx）后重新上传。');
    }

    const zip = new PizZip(templateBuffer);
    const doc = new Docxtemplater(zip, {
      paragraphLoop: true,
      linebreaks: true,
      delimiters: { start: '{{', end: '}}' },
      nullGetter: () => '',
    });

    doc.render(buildTemplateData(project));
    return doc.getZip().generate({ type: 'nodebuffer' });
  } catch (error) {
    if (error instanceof WordTemplateRenderError) throw error;
    console.warn('[onlyoffice] Word template render failed:', error);
    throw new WordTemplateRenderError('Word 模板渲染失败。请检查模板占位符格式，或重新上传标准 .docx 模板。');
  }
}

async function buildInitialReportBuffer(project: SharedProject): Promise<Buffer> {
  const templateBuffer = buildTemplateReportBuffer(project);
  if (templateBuffer) return templateBuffer;


  const reportData = buildReportData(project);
  const flat = reportData.flat;

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            text: '房地产估价报告',
            heading: HeadingLevel.TITLE,
            alignment: 'center',
          }),
          new Paragraph({ text: '' }),
          new Paragraph({ children: [new TextRun({ text: `项目名称：${pickReportValue(flat, '项目名称', 'project_name')}`, bold: true })] }),
          new Paragraph({ text: `项目编号：${pickReportValue(flat, '项目编号', 'project_number')}` }),
          new Paragraph({ text: `估价对象坐落：${pickReportValue(flat, '估价对象坐落', 'property_address')}` }),
          new Paragraph({ text: `价值时点：${pickReportValue(flat, '价值时点', 'valuation_date')}` }),
          new Paragraph({ text: `建筑面积：${pickReportValue(flat, '建筑面积', 'building_area')} 平方米` }),
          new Paragraph({ text: '' }),
          new Paragraph({ text: '一、估价结果', heading: HeadingLevel.HEADING_1 }),
          new Paragraph({ text: `最终评估单价：${pickReportValue(flat, '最终评估单价', 'finalConclusion_unitPrice')} 元/㎡` }),
          new Paragraph({ text: `最终评估总价：${pickReportValue(flat, '最终评估总价', 'finalConclusion_totalPrice')} 元` }),
          new Paragraph({ text: `最终评估总价大写：${pickReportValue(flat, '最终评估总价_大写')}` }),
          new Paragraph({ text: '' }),
          new Paragraph({ text: '二、比较法核心数据', heading: HeadingLevel.HEADING_1 }),
          new Paragraph({ text: `比较法最终单价：${pickReportValue(flat, '比较法_最终单价', 'salesComparison_finalUnitPrice')} 元/㎡` }),
          new Paragraph({ text: `比较法最终总价：${pickReportValue(flat, '比较法_最终总价', 'salesComparison_finalTotalPrice')} 元` }),
          new Paragraph({ text: `比较法权重说明：${pickReportValue(flat, '比较法_权重说明')}` }),
          new Paragraph({ text: '' }),
          new Paragraph({ text: '三、报告说明', heading: HeadingLevel.HEADING_1 }),
          new Paragraph({
            text: '本文件由 SmartVal 数据容器首次生成初稿，并通过 ONLYOFFICE Docs 在线编辑。生成后即成为人工主稿；后续数据变化不会自动覆盖本文档。',
          }),
        ],
      },
    ],
  });

  return Packer.toBuffer(doc);
}

export async function generateOnlyOfficeDraft(project: SharedProject): Promise<string> {
  ensureProjectDocumentDirs(project.id);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const draftPath = path.join(getOnlyOfficeGeneratedDir(project.id), `draft-${timestamp}.docx`);
  const buffer = await buildInitialReportBuffer(project);
  writeFileSync(draftPath, buffer);
  return draftPath;
}

export async function ensureOnlyOfficeReport(project: SharedProject): Promise<string> {
  ensureProjectDocumentDirs(project.id);
  const filePath = getOnlyOfficeReportPath(project.id);

  // CRITICAL: report.docx is the manually edited main report.
  // If it already exists, never regenerate or overwrite it here.
  if (existsSync(filePath)) return filePath;

  const buffer = await buildInitialReportBuffer(project);
  writeFileSync(filePath, buffer);
  writeOnlyOfficeReportMeta(project);
  return filePath;
}

export async function regenerateOnlyOfficeReport(project: SharedProject): Promise<string> {
  ensureProjectDocumentDirs(project.id);
  const filePath = getOnlyOfficeReportPath(project.id);

  if (existsSync(filePath)) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(getOnlyOfficeVersionsDir(project.id), `report-before-regenerate-${timestamp}.docx`);
    copyFileSync(filePath, backupPath);
  }

  const buffer = await buildInitialReportBuffer(project);
  writeFileSync(filePath, buffer);
  writeOnlyOfficeReportMeta(project);
  return filePath;
}

export function getOnlyOfficeDocumentKey(projectId: string): string {
  const filePath = getOnlyOfficeReportPath(projectId);
  const suffix = existsSync(filePath) ? String(Math.floor(statSync(filePath).mtimeMs)) : 'new';
  return `smartval-report-${projectId}-${suffix}`;
}
