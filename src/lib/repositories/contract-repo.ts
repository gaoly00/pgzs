import { randomUUID } from 'crypto';
import { writeAuditLogStrict } from '@/lib/audit-logger';
import { getDb } from '@/lib/db/index';
import { upsertProjectCommercialCard } from '@/lib/repositories/commercial-repo';
import {
  RepositoryConflictError,
  RepositoryNotFoundError,
  RepositoryValidationError,
} from '@/lib/repositories/workflow-errors';

export type ContractDateFormat = 'YYYY' | 'YYYYMM' | 'YYYYMMDD' | 'NONE';

export interface ContractNumberRule {
  id: string;
  tenantId: string;
  prefix: string;
  includeYear: boolean;
  includeMonth: boolean;
  dateFormat: ContractDateFormat;
  seqDigits: number;
  resetCycle: 'year' | 'month' | 'never';
  currentSeq: number;
  lastSeqDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContractTemplate {
  id: string;
  tenantId: string;
  name: string;
  category: string;
  description: string | null;
  contentTemplate: string;
  filePath: string | null;
  fileName: string | null;
  fileSize: number | null;
  isDefault: boolean;
  // 成套专属编号规则
  numberPrefix: string;
  dateFormat: ContractDateFormat;
  seqDigits: number;
  resetCycle: 'year' | 'month' | 'never';
  currentSeq: number;
  lastSeqDate: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type ContractStatus = 'draft' | 'approving' | 'approved' | 'archived' | 'rejected';

export interface ContractEvent {
  id: string;
  tenantId: string;
  projectId: string;
  contractId: string;
  eventType: string;
  actorId: string;
  fromStatus: ContractStatus | null;
  toStatus: ContractStatus;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ProjectContractRecord {
  id: string;
  tenantId: string;
  projectId: string;
  templateId: string | null;
  templateName?: string | null;
  contractType: string;
  contractNumber: string | null;
  contractName: string;
  clientName: string;
  clientContact: string | null;
  clientPhone: string | null;
  valuationTarget: string | null;
  valuationPurpose: string | null;
  expectedAmountCents: number;
  contentBody: string;
  filePath: string | null;
  fileName: string | null;
  status: ContractStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  signedDate: string | null;
  archiveFileName: string | null;
  archiveFileUrl: string | null;
  archivedBy: string | null;
  archivedAt: string | null;
}

export interface ProjectContractView {
  id: string;
  projectId: string;
  contractNumber: string;
  title: string;
  clientName: string;
  amountCents: number;
  status: 'draft' | 'under_review' | 'approved' | 'rejected' | 'signed' | 'archived';
  content: string;
  templateId?: string | null;
  approverId: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  signedDate: string | null;
  archiveFileName: string | null;
  archiveFileUrl: string | null;
  archivedAt: string | null;
  archivedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

// ----------------------------------------------------------------------
// 工具函数：机构业务时区日期计算
// ----------------------------------------------------------------------

function getBusinessDateParts(date: Date = new Date()): {
  yearStr: string;
  monthStr: string;
  dayStr: string;
  dateKeyMonth: string;
  dateKeyYear: string;
  dateKeyDay: string;
} {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date).map((part) => [part.type, part.value]),
  );
  const year = values.year;
  const month = values.month;
  const day = values.day;
  return {
    yearStr: String(year),
    monthStr: month,
    dayStr: day,
    dateKeyMonth: `${year}-${month}`,
    dateKeyYear: `${year}`,
    dateKeyDay: `${year}-${month}-${day}`,
  };
}

function computeNextSeq(
  lastSeqDate: string | null,
  resetCycle: 'year' | 'month' | 'never',
  currentSeq: number,
  localParts: ReturnType<typeof getBusinessDateParts>
): number {
  if (!lastSeqDate) return currentSeq + 1;

  let shouldReset = false;
  if (resetCycle === 'month') {
    const lastMonthKey = lastSeqDate.slice(0, 7);
    if (lastMonthKey !== localParts.dateKeyMonth) shouldReset = true;
  } else if (resetCycle === 'year') {
    const lastYearKey = lastSeqDate.slice(0, 4);
    if (lastYearKey !== localParts.dateKeyYear) shouldReset = true;
  }
  return shouldReset ? 1 : currentSeq + 1;
}

function formatContractNumberString(
  prefix: string,
  dateFormat: ContractDateFormat,
  seqDigits: number,
  seq: number,
  localParts: ReturnType<typeof getBusinessDateParts>
): string {
  const cleanPrefix = (prefix || 'HT').trim();
  let datePart = '';
  if (dateFormat === 'YYYYMM') {
    datePart = `${localParts.yearStr}${localParts.monthStr}`;
  } else if (dateFormat === 'YYYY') {
    datePart = localParts.yearStr;
  } else if (dateFormat === 'YYYYMMDD') {
    datePart = `${localParts.yearStr}${localParts.monthStr}${localParts.dayStr}`;
  }

  const seqPart = String(seq).padStart(Math.max(1, seqDigits), '0');
  if (datePart) {
    return `${cleanPrefix}-${datePart}-${seqPart}`;
  }
  return `${cleanPrefix}-${seqPart}`;
}

const VALID_DATE_FORMATS = new Set<ContractDateFormat>(['YYYY', 'YYYYMM', 'YYYYMMDD', 'NONE']);
const VALID_RESET_CYCLES = new Set<ContractNumberRule['resetCycle']>(['year', 'month', 'never']);

function normalizeDateFormat(value: unknown, fallback: ContractDateFormat = 'YYYYMM'): ContractDateFormat {
  if (typeof value === 'string' && VALID_DATE_FORMATS.has(value as ContractDateFormat)) {
    return value as ContractDateFormat;
  }
  if (value === undefined) return fallback;
  throw new RepositoryValidationError('合同编号日期格式无效');
}

function normalizeResetCycle(
  value: unknown,
  fallback: ContractNumberRule['resetCycle'] = 'month',
): ContractNumberRule['resetCycle'] {
  if (typeof value === 'string' && VALID_RESET_CYCLES.has(value as ContractNumberRule['resetCycle'])) {
    return value as ContractNumberRule['resetCycle'];
  }
  if (value === undefined) return fallback;
  throw new RepositoryValidationError('合同编号重置周期无效');
}

function normalizePrefix(value: unknown, fallback = 'HT'): string {
  if (value === undefined) return fallback;
  if (typeof value !== 'string') throw new RepositoryValidationError('合同编号前缀无效');
  const prefix = value.trim().toUpperCase() || 'HT';
  if (prefix.length > 30 || !/^[A-Z0-9_-]+$/.test(prefix)) {
    throw new RepositoryValidationError('合同编号前缀只能包含字母、数字、横线和下划线');
  }
  return prefix;
}

function normalizeSeqDigits(value: unknown, fallback = 3): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || Number(value) < 1 || Number(value) > 10) {
    throw new RepositoryValidationError('流水号位数必须是 1 到 10 之间的整数');
  }
  return Number(value);
}

function assertTenantProject(tenantId: string, projectId: string): void {
  const row = getDb().prepare('SELECT 1 FROM projects WHERE tenant_id = ? AND id = ?').get(tenantId, projectId);
  if (!row) throw new RepositoryNotFoundError('项目不存在');
}

function assertProjectOwner(tenantId: string, projectId: string, userId: string): void {
  const row = getDb().prepare(
    'SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND user_id = ?',
  ).get(tenantId, projectId, userId);
  if (!row) throw new RepositoryConflictError('只有项目作业人可以维护合同');
}

function assertTenantUser(tenantId: string, userId: string): void {
  const row = getDb().prepare('SELECT 1 FROM users WHERE tenant_id = ? AND id = ?').get(tenantId, userId);
  if (!row) throw new RepositoryValidationError('机构成员不存在');
}

function assertTenantTemplate(tenantId: string, templateId: string | null | undefined): void {
  if (!templateId) return;
  const row = getDb().prepare('SELECT 1 FROM contract_templates WHERE tenant_id = ? AND id = ?').get(tenantId, templateId);
  if (!row) throw new RepositoryValidationError('合同模板不存在或不属于当前机构');
}

function assertAmount(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RepositoryValidationError('合同金额无效');
  }
}

function appendContractEvent(input: Omit<ContractEvent, 'id' | 'createdAt'>): void {
  const db = getDb();
  const eventId = randomUUID();
  db.prepare(`
    INSERT INTO contract_events (
      id, tenant_id, project_id, contract_id, event_type, actor_id,
      from_status, to_status, details_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    eventId, input.tenantId, input.projectId, input.contractId, input.eventType,
    input.actorId, input.fromStatus, input.toStatus, JSON.stringify(input.details),
    new Date().toISOString(),
  );
  const actor = db.prepare('SELECT username FROM users WHERE tenant_id = ? AND id = ?')
    .get(input.tenantId, input.actorId) as { username: string } | undefined;
  if (!actor) throw new RepositoryValidationError('合同操作人不存在');
  writeAuditLogStrict({
    action: `contract.${input.eventType}`,
    userId: input.actorId,
    username: actor.username,
    tenantId: input.tenantId,
    targetId: input.contractId,
    targetType: 'project-contract',
    details: JSON.stringify({
      contractEventId: eventId,
      projectId: input.projectId,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      details: input.details,
    }),
  });
}

export function listProjectContractEvents(tenantId: string, projectId: string): ContractEvent[] {
  const rows = getDb().prepare(`
    SELECT * FROM contract_events
    WHERE tenant_id = ? AND project_id = ?
    ORDER BY created_at ASC, rowid ASC
  `).all(tenantId, projectId) as any[];
  return rows.map((row) => ({
    id: row.id,
    tenantId: row.tenant_id,
    projectId: row.project_id,
    contractId: row.contract_id,
    eventType: row.event_type,
    actorId: row.actor_id,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    details: JSON.parse(row.details_json || '{}'),
    createdAt: row.created_at,
  }));
}

// ----------------------------------------------------------------------
// 全局/机构编号规则（兼容保留）
// ----------------------------------------------------------------------

export function getContractNumberRule(tenantId: string): ContractNumberRule {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO contract_number_rules (
      id, tenant_id, prefix, include_year, include_month, date_format,
      seq_digits, reset_cycle, current_seq, created_at, updated_at
    ) VALUES (?, ?, 'HT', 1, 1, 'YYYYMM', 3, 'month', 0, ?, ?)
    ON CONFLICT(tenant_id) DO NOTHING
  `).run(randomUUID(), tenantId, now, now);
  const row = db.prepare('SELECT * FROM contract_number_rules WHERE tenant_id = ?').get(tenantId) as any;
  return {
    id: row.id,
    tenantId: row.tenant_id,
    prefix: row.prefix,
    includeYear: Boolean(row.include_year),
    includeMonth: Boolean(row.include_month),
    dateFormat: normalizeDateFormat(row.date_format, row.include_year && row.include_month ? 'YYYYMM' : row.include_year ? 'YYYY' : 'NONE'),
    seqDigits: row.seq_digits,
    resetCycle: row.reset_cycle,
    currentSeq: row.current_seq,
    lastSeqDate: row.last_seq_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function setContractNumberRule(
  tenantId: string,
  rule: Partial<Pick<ContractNumberRule, 'prefix' | 'includeYear' | 'includeMonth' | 'seqDigits' | 'resetCycle'>> & {
    dateFormat?: ContractDateFormat;
  }
): ContractNumberRule {
  const current = getContractNumberRule(tenantId);
  const prefix = normalizePrefix(rule.prefix, current.prefix);
  let includeYear = rule.includeYear !== undefined ? (rule.includeYear ? 1 : 0) : (current.includeYear ? 1 : 0);
  let includeMonth = rule.includeMonth !== undefined ? (rule.includeMonth ? 1 : 0) : (current.includeMonth ? 1 : 0);
  const dateFormat = normalizeDateFormat(rule.dateFormat, current.dateFormat);

  if (rule.dateFormat !== undefined) {
    if (dateFormat === 'YYYYMM' || dateFormat === 'YYYYMMDD' || dateFormat === 'YYYY') {
      includeYear = 1;
      includeMonth = dateFormat === 'YYYYMM' || dateFormat === 'YYYYMMDD' ? 1 : 0;
    } else if (dateFormat === 'NONE') {
      includeYear = 0;
      includeMonth = 0;
    }
  }

  const seqDigits = normalizeSeqDigits(rule.seqDigits, current.seqDigits);
  const resetCycle = normalizeResetCycle(rule.resetCycle, current.resetCycle);
  const now = new Date().toISOString();

  getDb().prepare(`
    UPDATE contract_number_rules
    SET prefix = ?, include_year = ?, include_month = ?, date_format = ?, seq_digits = ?, reset_cycle = ?, updated_at = ?
    WHERE tenant_id = ?
  `).run(prefix, includeYear, includeMonth, dateFormat, seqDigits, resetCycle, now, tenantId);

  return getContractNumberRule(tenantId);
}

export const updateContractNumberRule = setContractNumberRule;

// ----------------------------------------------------------------------
// 编号生成：原子事务发号 (支持按模板独立发号，未传模板则走全局规则)
// ----------------------------------------------------------------------

function generateContractNumberCandidateLocked(tenantId: string, templateId?: string | null): string {
  const db = getDb();
  const now = new Date();
  const localParts = getBusinessDateParts(now);
  const nowIso = now.toISOString();

  // 若指定了具体模板，则使用该模板专属编号规则生成编号
  if (templateId) {
    const tpl = db.prepare('SELECT * FROM contract_templates WHERE tenant_id = ? AND id = ?').get(tenantId, templateId) as any;
    if (tpl) {
      const resetCycle = normalizeResetCycle(tpl.reset_cycle);
      const currentSeq = Number(tpl.current_seq || 0);
      const nextSeq = computeNextSeq(tpl.last_seq_date, resetCycle, currentSeq, localParts);

      db.prepare(`
        UPDATE contract_templates
        SET current_seq = ?, last_seq_date = ?, updated_at = ?
        WHERE tenant_id = ? AND id = ?
      `).run(nextSeq, localParts.dateKeyDay, nowIso, tenantId, templateId);

      return formatContractNumberString(
        tpl.number_prefix || 'HT',
        normalizeDateFormat(tpl.date_format),
        normalizeSeqDigits(Number(tpl.seq_digits ?? 3)),
        nextSeq,
        localParts
      );
    }
    throw new RepositoryValidationError('合同模板不存在或不属于当前机构');
  }

  // 默认使用机构统一编号规则
  const rule = getContractNumberRule(tenantId);
  const nextSeq = computeNextSeq(rule.lastSeqDate, rule.resetCycle, rule.currentSeq, localParts);

  db.prepare(`
    UPDATE contract_number_rules
    SET current_seq = ?, last_seq_date = ?, updated_at = ?
    WHERE tenant_id = ?
  `).run(nextSeq, localParts.dateKeyDay, nowIso, tenantId);

  return formatContractNumberString(rule.prefix, rule.dateFormat, rule.seqDigits, nextSeq, localParts);
}

function generateContractNumberLocked(tenantId: string, templateId?: string | null): string {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = generateContractNumberCandidateLocked(tenantId, templateId);
    const used = getDb().prepare(
      'SELECT 1 FROM project_contracts WHERE tenant_id = ? AND contract_number = ? LIMIT 1',
    ).get(tenantId, candidate);
    if (!used) return candidate;
  }
  throw new RepositoryConflictError('无法生成唯一合同编号，请检查模板发号规则');
}

export function generateContractNumber(tenantId: string, templateId?: string | null): string {
  const transaction = getDb().transaction(() => generateContractNumberLocked(tenantId, templateId));
  return transaction.immediate();
}

export const generateNextContractNumber = generateContractNumber;

// ----------------------------------------------------------------------
// 合同模板 CRUD（成套方案）
// ----------------------------------------------------------------------

function mapContractTemplate(row: any): ContractTemplate {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    category: row.category ?? 'business',
    description: row.description ?? null,
    contentTemplate: row.content_template ?? '',
    filePath: row.file_path ?? null,
    fileName: row.file_name ?? null,
    fileSize: row.file_size !== null && row.file_size !== undefined ? Number(row.file_size) : null,
    isDefault: Boolean(row.is_default),
    numberPrefix: row.number_prefix ?? 'HT',
    dateFormat: row.date_format ?? 'YYYYMM',
    seqDigits: Number(row.seq_digits ?? 3),
    resetCycle: (row.reset_cycle ?? 'month') as 'year' | 'month' | 'never',
    currentSeq: Number(row.current_seq ?? 0),
    lastSeqDate: row.last_seq_date ?? null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listContractTemplates(tenantId: string): ContractTemplate[] {
  const rows = getDb().prepare(`
    SELECT * FROM contract_templates
    WHERE tenant_id = ?
    ORDER BY is_default DESC, created_at DESC
  `).all(tenantId) as any[];
  return rows.map(mapContractTemplate);
}

export const getContractTemplates = listContractTemplates;

export function getContractTemplateById(tenantId: string, id: string): ContractTemplate | null {
  const row = getDb().prepare(`
    SELECT * FROM contract_templates
    WHERE tenant_id = ? AND id = ?
  `).get(tenantId, id) as any;
  return row ? mapContractTemplate(row) : null;
}

export function createContractTemplate(
  tenantId: string,
  data: {
    name: string;
    category?: string;
    description?: string | null;
    contentTemplate?: string;
    filePath?: string | null;
    fileName?: string | null;
    fileSize?: number | null;
    isDefault?: boolean;
    numberPrefix?: string;
    dateFormat?: ContractDateFormat;
    seqDigits?: number;
    resetCycle?: 'year' | 'month' | 'never';
    createdBy: string;
  }
): ContractTemplate {
  const db = getDb();
  const id = randomUUID();
  const now = new Date().toISOString();
  const name = data.name.trim();
  if (!name || name.length > 200) throw new RepositoryValidationError('模板名称不能为空且不能超过 200 个字符');
  assertTenantUser(tenantId, data.createdBy);
  const numberPrefix = normalizePrefix(data.numberPrefix);
  const dateFormat = normalizeDateFormat(data.dateFormat);
  const seqDigits = normalizeSeqDigits(data.seqDigits);
  const resetCycle = normalizeResetCycle(data.resetCycle);

  const createTx = db.transaction(() => {
    if (data.isDefault) {
      db.prepare('UPDATE contract_templates SET is_default = 0 WHERE tenant_id = ?').run(tenantId);
    }

    db.prepare(`
      INSERT INTO contract_templates (
        id, tenant_id, name, category, description, content_template,
        file_path, file_name, file_size, is_default,
        number_prefix, date_format, seq_digits, reset_cycle, current_seq, last_seq_date,
        created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?)
    `).run(
      id,
      tenantId,
      name,
      data.category ?? 'business',
      data.description ?? null,
      data.contentTemplate ?? '',
      data.filePath ?? null,
      data.fileName ?? null,
      data.fileSize ?? null,
      data.isDefault ? 1 : 0,
      numberPrefix,
      dateFormat,
      seqDigits,
      resetCycle,
      data.createdBy,
      now,
      now
    );
  });

  createTx.immediate();
  return getContractTemplateById(tenantId, id)!;
}

export function updateContractTemplate(
  tenantId: string,
  id: string,
  data: {
    name?: string;
    category?: string;
    description?: string | null;
    contentTemplate?: string;
    filePath?: string | null;
    fileName?: string | null;
    fileSize?: number | null;
    isDefault?: boolean;
    numberPrefix?: string;
    dateFormat?: ContractDateFormat;
    seqDigits?: number;
    resetCycle?: 'year' | 'month' | 'never';
  }
): ContractTemplate | null {
  const existing = getContractTemplateById(tenantId, id);
  if (!existing) return null;

  const db = getDb();
  const now = new Date().toISOString();
  const nextName = data.name !== undefined ? data.name.trim() : existing.name;
  if (!nextName || nextName.length > 200) throw new RepositoryValidationError('模板名称不能为空且不能超过 200 个字符');
  const nextPrefix = normalizePrefix(data.numberPrefix, existing.numberPrefix);
  const nextDateFormat = normalizeDateFormat(data.dateFormat, existing.dateFormat);
  const nextSeqDigits = normalizeSeqDigits(data.seqDigits, existing.seqDigits);
  const nextResetCycle = normalizeResetCycle(data.resetCycle, existing.resetCycle);

  const updateTx = db.transaction(() => {
    if (data.isDefault) {
      db.prepare('UPDATE contract_templates SET is_default = 0 WHERE tenant_id = ?').run(tenantId);
    }

    const name = nextName;
    const category = data.category !== undefined ? data.category : existing.category;
    const description = data.description !== undefined ? data.description : existing.description;
    const contentTemplate = data.contentTemplate !== undefined ? data.contentTemplate : existing.contentTemplate;
    const filePath = data.filePath !== undefined ? data.filePath : existing.filePath;
    const fileName = data.fileName !== undefined ? data.fileName : existing.fileName;
    const fileSize = data.fileSize !== undefined ? data.fileSize : existing.fileSize;
    const isDefault = data.isDefault !== undefined ? (data.isDefault ? 1 : 0) : (existing.isDefault ? 1 : 0);
    const numberPrefix = nextPrefix;
    const dateFormat = nextDateFormat;
    const seqDigits = nextSeqDigits;
    const resetCycle = nextResetCycle;

    db.prepare(`
      UPDATE contract_templates
      SET name = ?, category = ?, description = ?, content_template = ?,
          file_path = ?, file_name = ?, file_size = ?, is_default = ?,
          number_prefix = ?, date_format = ?, seq_digits = ?, reset_cycle = ?,
          updated_at = ?
      WHERE tenant_id = ? AND id = ?
    `).run(
      name, category, description, contentTemplate,
      filePath, fileName, fileSize, isDefault,
      numberPrefix, dateFormat, seqDigits, resetCycle,
      now, tenantId, id
    );
  });

  updateTx.immediate();

  return getContractTemplateById(tenantId, id);
}

export function saveContractTemplate(
  tenantId: string,
  data: {
    id?: string;
    name: string;
    description?: string | null;
    content?: string;
    contentTemplate?: string;
    category?: 'business' | 'nda' | 'framework' | 'supplementary' | 'subcontract' | string;
    filePath?: string | null;
    fileName?: string | null;
    fileSize?: number | null;
    isDefault?: boolean;
    numberPrefix?: string;
    dateFormat?: ContractDateFormat;
    seqDigits?: number;
    resetCycle?: 'year' | 'month' | 'never';
  },
  userId: string
): ContractTemplate {
  if (data.id) {
    const updated = updateContractTemplate(tenantId, data.id, {
      name: data.name,
      description: data.description,
      contentTemplate: data.content ?? data.contentTemplate,
      category: data.category,
      filePath: data.filePath,
      fileName: data.fileName,
      fileSize: data.fileSize,
      isDefault: data.isDefault,
      numberPrefix: data.numberPrefix,
      dateFormat: data.dateFormat,
      seqDigits: data.seqDigits,
      resetCycle: data.resetCycle,
    });
    if (updated) return updated;
  }
  return createContractTemplate(tenantId, {
    name: data.name,
    category: data.category,
    description: data.description,
    contentTemplate: data.content ?? data.contentTemplate,
    filePath: data.filePath,
    fileName: data.fileName,
    fileSize: data.fileSize,
    isDefault: data.isDefault,
    numberPrefix: data.numberPrefix,
    dateFormat: data.dateFormat,
    seqDigits: data.seqDigits,
    resetCycle: data.resetCycle,
    createdBy: userId,
  });
}

export function deleteContractTemplate(tenantId: string, id: string): boolean {
  const existing = getContractTemplateById(tenantId, id);
  if (!existing) return false;
  const referenced = getDb().prepare(
    'SELECT 1 FROM project_contracts WHERE tenant_id = ? AND template_id = ? LIMIT 1',
  ).get(tenantId, id);
  if (referenced) throw new RepositoryConflictError('该模板已被项目合同使用，不能删除');
  return getDb().prepare('DELETE FROM contract_templates WHERE tenant_id = ? AND id = ?').run(tenantId, id).changes > 0;
}

// ----------------------------------------------------------------------
// 项目合同 (支持多合同 CRUD & 历史兼容)
// ----------------------------------------------------------------------

function mapProjectContractRecord(row: any): ProjectContractRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    projectId: row.project_id,
    templateId: row.template_id ?? null,
    templateName: row.template_name ?? null,
    contractType: row.contract_type ?? 'business',
    contractNumber: row.contract_number ?? null,
    contractName: row.contract_name,
    clientName: row.client_name,
    clientContact: row.client_contact ?? null,
    clientPhone: row.client_phone ?? null,
    valuationTarget: row.valuation_target ?? null,
    valuationPurpose: row.valuation_purpose ?? null,
    expectedAmountCents: row.expected_amount_cents ?? 0,
    contentBody: row.content_body ?? '',
    filePath: row.file_path ?? null,
    fileName: row.file_name ?? null,
    status: row.status as ContractStatus,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    approvedBy: row.approved_by ?? null,
    approvedAt: row.approved_at ?? null,
    rejectionReason: row.rejection_reason ?? null,
    signedDate: row.signed_date ?? null,
    archiveFileName: row.archive_file_name ?? null,
    archiveFileUrl: row.archive_file_url ?? null,
    archivedBy: row.archived_by ?? null,
    archivedAt: row.archived_at ?? null,
  };
}

export function listContractsByProject(tenantId: string, projectId: string): ProjectContractRecord[] {
  const rows = getDb().prepare(`
    SELECT pc.*, ct.name as template_name
    FROM project_contracts pc
    LEFT JOIN contract_templates ct ON pc.template_id = ct.id AND ct.tenant_id = pc.tenant_id
    WHERE pc.tenant_id = ? AND pc.project_id = ?
    ORDER BY pc.created_at ASC
  `).all(tenantId, projectId) as any[];
  return rows.map(mapProjectContractRecord);
}

export interface ListContractsFilter {
  tenantId: string;
  projectId?: string;
  contractType?: string;
  status?: ContractStatus;
  search?: string;
  page?: number;
  pageSize?: number;
}

export function listContracts(filter: ListContractsFilter): {
  items: ProjectContractRecord[];
  total: number;
  page: number;
  pageSize: number;
} {
  const db = getDb();
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.max(1, Math.min(100, filter.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const conditions: string[] = ['pc.tenant_id = ?'];
  const params: any[] = [filter.tenantId];

  if (filter.projectId) {
    conditions.push('pc.project_id = ?');
    params.push(filter.projectId);
  }
  if (filter.contractType) {
    conditions.push('pc.contract_type = ?');
    params.push(filter.contractType);
  }
  if (filter.status) {
    conditions.push('pc.status = ?');
    params.push(filter.status);
  }
  if (filter.search && filter.search.trim()) {
    const searchPattern = `%${filter.search.trim()}%`;
    conditions.push('(pc.contract_name LIKE ? OR pc.contract_number LIKE ? OR pc.client_name LIKE ?)');
    params.push(searchPattern, searchPattern, searchPattern);
  }

  const whereClause = conditions.join(' AND ');

  const totalRow = db.prepare(`
    SELECT COUNT(*) as count
    FROM project_contracts pc
    WHERE ${whereClause}
  `).get(...params) as { count: number };

  const rows = db.prepare(`
    SELECT pc.*, ct.name as template_name
    FROM project_contracts pc
    LEFT JOIN contract_templates ct ON pc.template_id = ct.id AND ct.tenant_id = pc.tenant_id
    WHERE ${whereClause}
    ORDER BY pc.created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, pageSize, offset) as any[];

  return {
    items: rows.map(mapProjectContractRecord),
    total: totalRow?.count ?? 0,
    page,
    pageSize,
  };
}

export function getContractById(tenantId: string, id: string): ProjectContractRecord | null {
  const row = getDb().prepare(`
    SELECT pc.*, ct.name as template_name
    FROM project_contracts pc
    LEFT JOIN contract_templates ct ON pc.template_id = ct.id AND ct.tenant_id = pc.tenant_id
    WHERE pc.tenant_id = ? AND pc.id = ?
  `).get(tenantId, id) as any;
  return row ? mapProjectContractRecord(row) : null;
}

export function createContract(
  tenantId: string,
  data: {
    projectId: string;
    templateId?: string | null;
    contractType?: string;
    contractNumber?: string | null;
    contractName: string;
    clientName: string;
    clientContact?: string | null;
    clientPhone?: string | null;
    valuationTarget?: string | null;
    valuationPurpose?: string | null;
    expectedAmountCents?: number;
    contentBody?: string;
    filePath?: string | null;
    fileName?: string | null;
    status?: ContractStatus;
    createdBy: string;
  }
): ProjectContractRecord {
  assertTenantProject(tenantId, data.projectId);
  assertTenantUser(tenantId, data.createdBy);
  assertTenantTemplate(tenantId, data.templateId);
  assertAmount(data.expectedAmountCents ?? 0);
  if (data.status && data.status !== 'draft') {
    throw new RepositoryValidationError('新建合同必须从草稿状态开始');
  }
  const id = randomUUID();
  const now = new Date().toISOString();

  // 若未指定合同编号且传入状态为 approved 时发号，草稿阶段默认留空（待审批时生成）或按需生成
  const contractNumber = data.contractNumber ?? null;

  const db = getDb();
  db.transaction(() => {
    db.prepare(`
      INSERT INTO project_contracts (
        id, tenant_id, project_id, template_id, contract_type, contract_number,
        contract_name, client_name, client_contact, client_phone,
        valuation_target, valuation_purpose, expected_amount_cents,
        content_body, file_path, file_name, status, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, tenantId, data.projectId, data.templateId ?? null, data.contractType ?? 'business',
      contractNumber, data.contractName, data.clientName, data.clientContact ?? null,
      data.clientPhone ?? null, data.valuationTarget ?? null, data.valuationPurpose ?? null,
      data.expectedAmountCents ?? 0, data.contentBody ?? '', data.filePath ?? null,
      data.fileName ?? null, 'draft', data.createdBy, now, now,
    );
    appendContractEvent({
      tenantId,
      projectId: data.projectId,
      contractId: id,
      eventType: 'draft_created',
      actorId: data.createdBy,
      fromStatus: null,
      toStatus: 'draft',
      details: {},
    });
  }).immediate();

  return getContractById(tenantId, id)!;
}

export function updateContract(
  tenantId: string,
  id: string,
  data: Partial<{
    templateId: string | null;
    contractType: string;
    contractNumber: string | null;
    contractName: string;
    clientName: string;
    clientContact: string | null;
    clientPhone: string | null;
    valuationTarget: string | null;
    valuationPurpose: string | null;
    expectedAmountCents: number;
    contentBody: string;
    filePath: string | null;
    fileName: string | null;
    status: ContractStatus;
    approvedBy: string | null;
    approvedAt: string | null;
    rejectionReason: string | null;
    signedDate: string | null;
    archiveFileName: string | null;
    archiveFileUrl: string | null;
    archivedBy: string | null;
    archivedAt: string | null;
  }>,
  transition?: { actorId: string; eventType: string; details?: Record<string, unknown> },
): ProjectContractRecord | null {
  const existing = getContractById(tenantId, id);
  if (!existing) return null;
  assertTenantTemplate(tenantId, data.templateId);
  if (data.expectedAmountCents !== undefined) assertAmount(data.expectedAmountCents);

  const now = new Date().toISOString();
  const templateId = data.templateId !== undefined ? data.templateId : existing.templateId;
  const contractType = data.contractType !== undefined ? data.contractType : existing.contractType;
  const contractNumber = data.contractNumber !== undefined ? data.contractNumber : existing.contractNumber;
  const contractName = data.contractName !== undefined ? data.contractName : existing.contractName;
  const clientName = data.clientName !== undefined ? data.clientName : existing.clientName;
  const clientContact = data.clientContact !== undefined ? data.clientContact : existing.clientContact;
  const clientPhone = data.clientPhone !== undefined ? data.clientPhone : existing.clientPhone;
  const valuationTarget = data.valuationTarget !== undefined ? data.valuationTarget : existing.valuationTarget;
  const valuationPurpose = data.valuationPurpose !== undefined ? data.valuationPurpose : existing.valuationPurpose;
  const expectedAmountCents = data.expectedAmountCents !== undefined ? data.expectedAmountCents : existing.expectedAmountCents;
  const contentBody = data.contentBody !== undefined ? data.contentBody : existing.contentBody;
  const filePath = data.filePath !== undefined ? data.filePath : existing.filePath;
  const fileName = data.fileName !== undefined ? data.fileName : existing.fileName;
  const status = data.status !== undefined ? data.status : existing.status;
  if (status !== existing.status && !transition) {
    throw new RepositoryValidationError('合同状态变更必须记录操作事件');
  }
  const approvedBy = data.approvedBy !== undefined ? data.approvedBy : existing.approvedBy;
  const approvedAt = data.approvedAt !== undefined ? data.approvedAt : existing.approvedAt;
  const rejectionReason = data.rejectionReason !== undefined ? data.rejectionReason : existing.rejectionReason;
  const signedDate = data.signedDate !== undefined ? data.signedDate : existing.signedDate;
  const archiveFileName = data.archiveFileName !== undefined ? data.archiveFileName : existing.archiveFileName;
  const archiveFileUrl = data.archiveFileUrl !== undefined ? data.archiveFileUrl : existing.archiveFileUrl;
  const archivedBy = data.archivedBy !== undefined ? data.archivedBy : existing.archivedBy;
  const archivedAt = data.archivedAt !== undefined ? data.archivedAt : existing.archivedAt;

  const db = getDb();
  db.transaction(() => {
    db.prepare(`
      UPDATE project_contracts
      SET template_id = ?, contract_type = ?, contract_number = ?, contract_name = ?, client_name = ?,
          client_contact = ?, client_phone = ?, valuation_target = ?, valuation_purpose = ?,
          expected_amount_cents = ?, content_body = ?, file_path = ?, file_name = ?,
          status = ?, approved_by = ?, approved_at = ?, rejection_reason = ?,
          signed_date = ?, archive_file_name = ?, archive_file_url = ?, archived_by = ?, archived_at = ?,
          updated_at = ?
      WHERE tenant_id = ? AND id = ?
    `).run(
      templateId, contractType, contractNumber, contractName, clientName, clientContact,
      clientPhone, valuationTarget, valuationPurpose, expectedAmountCents, contentBody,
      filePath, fileName, status, approvedBy, approvedAt, rejectionReason, signedDate,
      archiveFileName, archiveFileUrl, archivedBy, archivedAt, now, tenantId, id,
    );
    if (transition) {
      appendContractEvent({
        tenantId,
        projectId: existing.projectId,
        contractId: existing.id,
        eventType: transition.eventType,
        actorId: transition.actorId,
        fromStatus: existing.status,
        toStatus: status,
        details: transition.details ?? {},
      });
    }
  }).immediate();

  return getContractById(tenantId, id);
}

export function deleteContract(tenantId: string, id: string): boolean {
  const db = getDb();
  const hasEvents = db.prepare(
    'SELECT 1 FROM contract_events WHERE tenant_id = ? AND contract_id = ? LIMIT 1',
  ).get(tenantId, id);
  if (hasEvents) throw new RepositoryConflictError('合同已有业务事件，不能物理删除');
  return db.prepare('DELETE FROM project_contracts WHERE tenant_id = ? AND id = ?').run(tenantId, id).changes > 0;
}

// ----------------------------------------------------------------------
// 兼容旧版单一合同 API (带有事务一致性与商机联动)
// ----------------------------------------------------------------------

function mapRecordToView(row: ProjectContractRecord): ProjectContractView {
  let mappedStatus: ProjectContractView['status'] = 'draft';
  if (row.status === 'approving') mappedStatus = 'under_review';
  else if (row.status === 'approved') mappedStatus = 'approved';
  else if (row.status === 'rejected') mappedStatus = 'rejected';
  else if (row.status === 'archived') mappedStatus = row.signedDate ? 'signed' : 'archived';

  return {
    id: row.id,
    projectId: row.projectId,
    contractNumber: row.contractNumber || '',
    title: row.contractName,
    clientName: row.clientName,
    amountCents: row.expectedAmountCents,
    status: mappedStatus,
    content: row.contentBody,
    templateId: row.templateId,
    approverId: row.approvedBy,
    approvedAt: row.approvedAt,
    rejectionReason: row.rejectionReason,
    signedDate: row.signedDate,
    archiveFileName: row.archiveFileName,
    archiveFileUrl: row.archiveFileUrl,
    archivedAt: row.archivedAt,
    archivedBy: row.archivedBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function getProjectContract(tenantId: string, projectId: string): ProjectContractView | null {
  const contracts = listContractsByProject(tenantId, projectId);
  if (contracts.length === 0) return null;
  return mapRecordToView(contracts[0]);
}

export function saveProjectContractDraft(
  tenantId: string,
  projectId: string,
  userId: string,
  input: {
    title: string;
    amountCents: number;
    clientName?: string;
    content?: string;
    templateId?: string | null;
    clientContact?: string | null;
    clientPhone?: string | null;
    valuationPurpose?: string | null;
  }
): ProjectContractView {
  assertTenantProject(tenantId, projectId);
  assertTenantUser(tenantId, userId);
  assertProjectOwner(tenantId, projectId, userId);
  assertTenantTemplate(tenantId, input.templateId);
  assertAmount(input.amountCents);
  const contracts = listContractsByProject(tenantId, projectId);
  if (contracts.length === 0) {
    const created = createContract(tenantId, {
      projectId,
      templateId: input.templateId,
      contractName: input.title,
      clientName: input.clientName || '委托方',
      clientContact: input.clientContact,
      clientPhone: input.clientPhone,
      valuationPurpose: input.valuationPurpose,
      expectedAmountCents: input.amountCents,
      contentBody: input.content || '',
      status: 'draft',
      createdBy: userId,
    });
    return mapRecordToView(created);
  }

  const primary = contracts[0];
  if (primary.status !== 'draft' && primary.status !== 'rejected') {
    throw new RepositoryConflictError('当前合同状态不能修改草稿');
  }
  const updated = updateContract(tenantId, primary.id, {
    contractName: input.title,
    clientName: input.clientName || primary.clientName,
    expectedAmountCents: input.amountCents,
    contentBody: input.content !== undefined ? input.content : primary.contentBody,
    templateId: input.templateId !== undefined ? input.templateId : primary.templateId,
    clientContact: input.clientContact !== undefined ? input.clientContact : primary.clientContact,
    clientPhone: input.clientPhone !== undefined ? input.clientPhone : primary.clientPhone,
    valuationPurpose: input.valuationPurpose !== undefined ? input.valuationPurpose : primary.valuationPurpose,
    status: 'draft',
    rejectionReason: null,
  }, { actorId: userId, eventType: 'draft_saved' });
  return mapRecordToView(updated!);
}

export function submitProjectContractForApproval(
  tenantId: string,
  projectId: string,
  actorId: string,
): ProjectContractView {
  const transaction = getDb().transaction(() => {
    const contracts = listContractsByProject(tenantId, projectId);
    if (contracts.length === 0) throw new RepositoryNotFoundError('合同不存在');
    const primary = contracts[0];
    if (primary.status !== 'draft' && primary.status !== 'rejected') {
      throw new RepositoryConflictError('只有草稿或已驳回合同可以提交审批');
    }
    assertTenantUser(tenantId, actorId);
    return updateContract(
      tenantId,
      primary.id,
      { status: 'approving', rejectionReason: null },
      { actorId, eventType: 'submitted_for_approval' },
    )!;
  });
  return mapRecordToView(transaction.immediate());
}

export function approveProjectContract(
  tenantId: string,
  projectId: string,
  approverId: string
): ProjectContractView {
  const db = getDb();
  let updatedRecord: ProjectContractRecord | null = null;

  const approveTx = db.transaction(() => {
    const contracts = listContractsByProject(tenantId, projectId);
    if (contracts.length === 0) {
      throw new RepositoryNotFoundError('合同不存在');
    }
    const primary = contracts[0];
    if (primary.status !== 'approving') {
      throw new RepositoryConflictError('只有审批中的合同可以批准');
    }
    assertTenantUser(tenantId, approverId);
    const now = new Date().toISOString();

    // 发号：优先使用关联模板专属编号规则生成编号
    const finalNumber = primary.contractNumber || generateContractNumberLocked(tenantId, primary.templateId);

    const updated = updateContract(tenantId, primary.id, {
      contractNumber: finalNumber,
      status: 'approved',
      approvedBy: approverId,
      approvedAt: now,
    }, { actorId: approverId, eventType: 'approved' });

    if (!updated) {
      throw new RepositoryConflictError('合同审批状态更新失败');
    }
    updatedRecord = updated;

    // 同步到商机卡片
    upsertProjectCommercialCard({
      tenantId,
      projectId,
      contractNumber: finalNumber,
      expectedAmountCents: primary.expectedAmountCents,
      actorId: approverId,
    });
  });

  approveTx.immediate();
  return mapRecordToView(updatedRecord!);
}

export function rejectProjectContract(
  tenantId: string,
  projectId: string,
  actorId: string,
  reason: string
): ProjectContractView {
  const rejectionReason = reason.trim();
  if (!rejectionReason) throw new RepositoryValidationError('请填写驳回原因');
  const transaction = getDb().transaction(() => {
    const contracts = listContractsByProject(tenantId, projectId);
    if (contracts.length === 0) throw new RepositoryNotFoundError('合同不存在');
    const primary = contracts[0];
    if (primary.status !== 'approving') {
      throw new RepositoryConflictError('只有审批中的合同可以驳回');
    }
    assertTenantUser(tenantId, actorId);
    return updateContract(
      tenantId,
      primary.id,
      { status: 'rejected', rejectionReason },
      { actorId, eventType: 'rejected', details: { reason: rejectionReason } },
    )!;
  });
  return mapRecordToView(transaction.immediate());
}

export function archiveProjectContract(
  tenantId: string,
  projectId: string,
  archivedBy: string,
  input: {
    signedDate?: string;
    archiveFileName?: string;
    archiveFileUrl?: string;
  }
): ProjectContractView {
  const transaction = getDb().transaction(() => {
    const contracts = listContractsByProject(tenantId, projectId);
    if (contracts.length === 0) throw new RepositoryNotFoundError('合同不存在');
    const primary = contracts[0];
    if (primary.status !== 'approved') {
      throw new RepositoryConflictError('只有已批准合同可以归档');
    }
    assertTenantUser(tenantId, archivedBy);
    const now = new Date().toISOString();
    return updateContract(tenantId, primary.id, {
      status: 'archived',
      signedDate: input.signedDate || primary.signedDate || getBusinessDateParts().dateKeyDay,
      archiveFileName: input.archiveFileName ?? primary.archiveFileName,
      archiveFileUrl: input.archiveFileUrl ?? primary.archiveFileUrl,
      archivedBy,
      archivedAt: now,
    }, { actorId: archivedBy, eventType: 'archived' })!;
  });
  return mapRecordToView(transaction.immediate());
}
