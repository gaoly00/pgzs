import { randomUUID } from 'crypto';

import { writeAuditLogStrict } from '@/lib/audit-logger';
import { getDb } from '@/lib/db/index';
import { getProjectSolutionBinding } from '@/lib/repositories/project-workflow-repo';
import { getManagedOrganizationUnitIds, hasBusinessRole } from '@/lib/organization-store';
import { RepositoryConflictError, RepositoryNotFoundError, RepositoryValidationError } from './workflow-errors';

export type CommissionContributionRole = 'business_development' | 'site_inspection' | 'report_author' | 'report_reviewer' | 'other';
export type PaymentEventStatus = 'pending' | 'confirmed' | 'rejected';

export const COMMISSION_CONTRIBUTION_ROLES: CommissionContributionRole[] = [
  'business_development',
  'site_inspection',
  'report_author',
  'report_reviewer',
  'other',
];

export interface ProjectCommercialCard {
  projectId: string;
  tenantId: string;
  contractNumber: string;
  pricingSource: string;
  expectedAmountCents: number;
  dueDate: string | null;
  requireFullPaymentBeforeIssuance: boolean;
  specialApprovedBy: string | null;
  specialApprovedAt: string | null;
  specialApprovalReason: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectPaymentEvent {
  id: string;
  tenantId: string;
  projectId: string;
  amountCents: number;
  receivedAt: string;
  referenceNumber: string;
  note: string;
  status: PaymentEventStatus;
  confirmedBy: string | null;
  confirmedAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  createdBy: string;
  creatorDisplayName?: string;
  createdAt: string;
  voidedBy: string | null;
  voidedAt: string | null;
  voidReason: string | null;
}

function appendPaymentAudit(input: {
  tenantId: string;
  projectId: string;
  paymentId: string;
  actorId: string;
  action: 'record' | 'confirm' | 'reject' | 'void';
  details?: Record<string, unknown>;
}): void {
  const actor = getDb().prepare('SELECT username FROM users WHERE tenant_id = ? AND id = ?')
    .get(input.tenantId, input.actorId) as { username: string } | undefined;
  if (!actor) throw new RepositoryValidationError('机构成员不存在');
  writeAuditLogStrict({
    action: `commercial.payment.${input.action}`,
    userId: input.actorId,
    username: actor.username,
    tenantId: input.tenantId,
    targetId: input.paymentId,
    targetType: 'project-payment',
    details: JSON.stringify({ projectId: input.projectId, ...input.details }),
  });
}

export interface ProjectCommissionSplit {
  id: string;
  tenantId: string;
  projectId: string;
  userId: string;
  userDisplayName: string;
  contributionRole: CommissionContributionRole;
  ratioBps: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  fullAmountCents: number;
  releasedAmountCents: number;
}

export interface ProjectCommercialSummary {
  card: ProjectCommercialCard | null;
  payments: ProjectPaymentEvent[];
  confirmedReceivedCents: number;
  pendingReceivedCents: number;
  outstandingCents: number;
  paymentRatioBps: number;
  isSettled: boolean;
  issuanceReady: boolean;
  splits: ProjectCommissionSplit[];
}

interface CardRow {
  project_id: string;
  tenant_id: string;
  contract_number: string;
  pricing_source: string;
  expected_amount_cents: number;
  due_date: string | null;
  require_full_payment_before_issuance: number;
  special_approved_by: string | null;
  special_approved_at: string | null;
  special_approval_reason: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

interface PaymentRow {
  id: string;
  tenant_id: string;
  project_id: string;
  amount_cents: number;
  received_at: string;
  reference_number: string;
  note: string;
  status?: string;
  confirmed_by?: string | null;
  confirmed_at?: string | null;
  rejected_by?: string | null;
  rejected_at?: string | null;
  rejection_reason?: string | null;
  created_by: string;
  created_at: string;
  voided_by: string | null;
  voided_at: string | null;
  void_reason: string | null;
  creator_display_name?: string;
}

function mapCard(row: CardRow): ProjectCommercialCard {
  return {
    projectId: row.project_id,
    tenantId: row.tenant_id,
    contractNumber: row.contract_number,
    pricingSource: row.pricing_source,
    expectedAmountCents: row.expected_amount_cents,
    dueDate: row.due_date,
    requireFullPaymentBeforeIssuance: row.require_full_payment_before_issuance === 1,
    specialApprovedBy: row.special_approved_by,
    specialApprovedAt: row.special_approved_at,
    specialApprovalReason: row.special_approval_reason,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPayment(row: PaymentRow): ProjectPaymentEvent {
  const status = (row.status as PaymentEventStatus) || 'confirmed';
  return {
    id: row.id,
    tenantId: row.tenant_id,
    projectId: row.project_id,
    amountCents: row.amount_cents,
    receivedAt: row.received_at,
    referenceNumber: row.reference_number,
    note: row.note,
    status,
    confirmedBy: row.confirmed_by ?? null,
    confirmedAt: row.confirmed_at ?? null,
    rejectedBy: row.rejected_by ?? null,
    rejectedAt: row.rejected_at ?? null,
    rejectionReason: row.rejection_reason ?? null,
    createdBy: row.created_by,
    creatorDisplayName: row.creator_display_name,
    createdAt: row.created_at,
    voidedBy: row.voided_by,
    voidedAt: row.voided_at,
    voidReason: row.void_reason,
  };
}

function assertProject(tenantId: string, projectId: string): void {
  const project = getDb().prepare('SELECT 1 FROM projects WHERE tenant_id = ? AND id = ?').get(tenantId, projectId);
  if (!project) throw new RepositoryNotFoundError('项目不存在');
}

function assertCommercialTermsMutable(tenantId: string, projectId: string): void {
  if (getProjectSolutionBinding(tenantId, projectId)?.workflowState === 'issued') {
    throw new RepositoryConflictError('项目已正式出具，商务条款和提成分配已冻结');
  }
}

function projectAccessRow(tenantId: string, projectId: string): { user_id: string; organization_unit_id: string | null } {
  const project = getDb().prepare(
    'SELECT user_id, organization_unit_id FROM projects WHERE tenant_id = ? AND id = ?',
  ).get(tenantId, projectId) as { user_id: string; organization_unit_id: string | null } | undefined;
  if (!project) throw new RepositoryNotFoundError('项目不存在');
  return project;
}

export function canViewProjectCommercial(input: {
  tenantId: string;
  projectId: string;
  userId: string;
  role: string;
}): boolean {
  if (input.role === 'admin'
    || hasBusinessRole(input.tenantId, input.userId, 'finance')
    || hasBusinessRole(input.tenantId, input.userId, 'institution_viewer')) return true;
  const project = projectAccessRow(input.tenantId, input.projectId);
  if (project.user_id === input.userId) return true;
  return Boolean(project.organization_unit_id
    && getManagedOrganizationUnitIds(input.tenantId, input.userId).includes(project.organization_unit_id));
}

export function canManageProjectCommercialTerms(input: {
  tenantId: string;
  projectId: string;
  userId: string;
}): boolean {
  if (hasBusinessRole(input.tenantId, input.userId, 'finance')) return true;
  const project = projectAccessRow(input.tenantId, input.projectId);
  return project.user_id === input.userId;
}

export function canManageProjectCommissionSplits(input: {
  tenantId: string;
  projectId: string;
  userId: string;
}): boolean {
  if (hasBusinessRole(input.tenantId, input.userId, 'finance')) return true;
  const project = projectAccessRow(input.tenantId, input.projectId);
  return Boolean(project.organization_unit_id
    && getManagedOrganizationUnitIds(input.tenantId, input.userId).includes(project.organization_unit_id));
}

function assertTenantUser(tenantId: string, userId: string): void {
  const user = getDb().prepare('SELECT 1 FROM users WHERE tenant_id = ? AND id = ?').get(tenantId, userId);
  if (!user) throw new RepositoryValidationError('机构成员不存在');
}

function optionalText(value: string | null | undefined, label: string, maxLength: number): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (trimmed.length > maxLength) throw new RepositoryValidationError(`${label}不能超过 ${maxLength} 个字符`);
  return trimmed;
}

function assertAmount(value: number, label: string, allowZero = false): void {
  if (!Number.isSafeInteger(value) || value < 0 || (!allowZero && value === 0)) {
    throw new RepositoryValidationError(`${label}必须是有效的金额`);
  }
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function getProjectCommercialCard(tenantId: string, projectId: string): ProjectCommercialCard | null {
  const row = getDb().prepare(
    'SELECT * FROM project_commercial_cards WHERE tenant_id = ? AND project_id = ?',
  ).get(tenantId, projectId) as CardRow | undefined;
  return row ? mapCard(row) : null;
}

export function listProjectPaymentEvents(tenantId: string, projectId: string): ProjectPaymentEvent[] {
  const rows = getDb().prepare(
    `SELECT payment.*, COALESCE(NULLIF(TRIM(u.display_name), ''), u.username) AS creator_display_name
     FROM project_payment_events payment
     LEFT JOIN users u ON u.id = payment.created_by AND u.tenant_id = payment.tenant_id
     WHERE payment.tenant_id = ? AND payment.project_id = ?
     ORDER BY payment.received_at DESC, payment.created_at DESC`,
  ).all(tenantId, projectId) as PaymentRow[];
  return rows.map(mapPayment);
}

function confirmedReceivedCents(tenantId: string, projectId: string): number {
  const row = getDb().prepare(
    `SELECT COALESCE(SUM(amount_cents), 0) AS total
     FROM project_payment_events
     WHERE tenant_id = ? AND project_id = ? AND voided_at IS NULL AND (status IS NULL OR status = 'confirmed')`,
  ).get(tenantId, projectId) as { total: number };
  return row.total;
}

function pendingReceivedCents(tenantId: string, projectId: string): number {
  const row = getDb().prepare(
    `SELECT COALESCE(SUM(amount_cents), 0) AS total
     FROM project_payment_events
     WHERE tenant_id = ? AND project_id = ? AND voided_at IS NULL AND status = 'pending'`,
  ).get(tenantId, projectId) as { total: number };
  return row.total;
}

export function upsertProjectCommercialCard(input: {
  tenantId: string;
  projectId: string;
  contractNumber?: string;
  pricingSource?: string;
  expectedAmountCents: number;
  dueDate?: string | null;
  requireFullPaymentBeforeIssuance?: boolean;
  actorId: string;
}): ProjectCommercialCard {
  assertProject(input.tenantId, input.projectId);
  assertCommercialTermsMutable(input.tenantId, input.projectId);
  assertTenantUser(input.tenantId, input.actorId);
  assertAmount(input.expectedAmountCents, '应收金额', true);
  const contractNumber = optionalText(input.contractNumber ?? '', '合同编号', 120) ?? '';
  const pricingSource = optionalText(input.pricingSource ?? '', '收费来源说明', 500) ?? '';
  const dueDate = optionalText(input.dueDate, '约定回款日', 20);
  if (dueDate && !isCalendarDate(dueDate)) throw new RepositoryValidationError('约定回款日格式无效');
  const current = getProjectCommercialCard(input.tenantId, input.projectId);
  if (current && current.expectedAmountCents !== input.expectedAmountCents
    && confirmedReceivedCents(input.tenantId, input.projectId) > 0) {
    throw new RepositoryConflictError('已有已确认收款，不能修改应收金额');
  }
  const now = new Date().toISOString();
  getDb().prepare(
    `INSERT INTO project_commercial_cards (
      project_id, tenant_id, contract_number, pricing_source, expected_amount_cents, due_date,
      require_full_payment_before_issuance, special_approved_by, special_approved_at,
      special_approval_reason, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?)
    ON CONFLICT(project_id) DO UPDATE SET
      contract_number = excluded.contract_number,
      pricing_source = excluded.pricing_source,
      expected_amount_cents = excluded.expected_amount_cents,
      due_date = excluded.due_date,
      require_full_payment_before_issuance = excluded.require_full_payment_before_issuance,
      updated_at = excluded.updated_at
    WHERE project_commercial_cards.tenant_id = excluded.tenant_id`,
  ).run(
    input.projectId,
    input.tenantId,
    contractNumber,
    pricingSource,
    input.expectedAmountCents,
    dueDate,
    input.requireFullPaymentBeforeIssuance === false ? 0 : 1,
    input.actorId,
    now,
    now,
  );
  return getProjectCommercialCard(input.tenantId, input.projectId)!;
}

export function recordProjectPayment(input: {
  tenantId: string;
  projectId: string;
  amountCents: number;
  receivedAt: string;
  referenceNumber?: string;
  note?: string;
  actorId: string;
  status?: PaymentEventStatus;
}): ProjectPaymentEvent {
  assertProject(input.tenantId, input.projectId);
  assertTenantUser(input.tenantId, input.actorId);
  const card = getProjectCommercialCard(input.tenantId, input.projectId);
  if (!card) {
    throw new RepositoryConflictError('请先设置合同编号与应收金额');
  }
  assertAmount(input.amountCents, '收款金额');
  if (!isCalendarDate(input.receivedAt)) {
    throw new RepositoryValidationError('到账日期格式无效');
  }
  const referenceNumber = optionalText(input.referenceNumber ?? '', '付款方/银行流水号', 120) ?? '';
  const note = optionalText(input.note ?? '', '认领说明', 500) ?? '';
  const id = randomUUID();
  const now = new Date().toISOString();
  const isFinance = hasBusinessRole(input.tenantId, input.actorId, 'finance');
  const initialStatus = input.status || (isFinance ? 'confirmed' : 'pending');

  const db = getDb();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO project_payment_events (
        id, tenant_id, project_id, amount_cents, received_at, reference_number, note, status,
        confirmed_by, confirmed_at, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id, input.tenantId, input.projectId, input.amountCents, input.receivedAt,
      referenceNumber, note, initialStatus,
      initialStatus === 'confirmed' ? input.actorId : null,
      initialStatus === 'confirmed' ? now : null,
      input.actorId, now,
    );
    appendPaymentAudit({
      tenantId: input.tenantId,
      projectId: input.projectId,
      paymentId: id,
      actorId: input.actorId,
      action: 'record',
      details: { amountCents: input.amountCents, status: initialStatus },
    });
  })();
  const payment = db.prepare('SELECT * FROM project_payment_events WHERE id = ?').get(id) as PaymentRow | undefined;
  if (!payment) throw new RepositoryNotFoundError('收款记录不存在');
  return mapPayment(payment);
}

export function confirmProjectPayment(input: {
  tenantId: string;
  projectId: string;
  paymentId: string;
  actorId: string;
}): ProjectPaymentEvent {
  assertTenantUser(input.tenantId, input.actorId);
  const now = new Date().toISOString();
  const db = getDb();
  db.transaction(() => {
    const result = db.prepare(
      `UPDATE project_payment_events
       SET status = 'confirmed', confirmed_by = ?, confirmed_at = ?, rejected_by = NULL, rejected_at = NULL, rejection_reason = NULL
       WHERE id = ? AND tenant_id = ? AND project_id = ? AND status = 'pending' AND voided_at IS NULL`,
    ).run(input.actorId, now, input.paymentId, input.tenantId, input.projectId);
    if (result.changes !== 1) throw new RepositoryConflictError('只有待确认收款可以确认入账');
    appendPaymentAudit({ ...input, action: 'confirm' });
  })();
  return mapPayment(db.prepare('SELECT * FROM project_payment_events WHERE id = ?').get(input.paymentId) as PaymentRow);
}

export function rejectProjectPayment(input: {
  tenantId: string;
  projectId: string;
  paymentId: string;
  reason: string;
  actorId: string;
}): ProjectPaymentEvent {
  assertTenantUser(input.tenantId, input.actorId);
  const reason = optionalText(input.reason, '驳回原因', 300);
  if (!reason) throw new RepositoryValidationError('请填写驳回原因');
  const now = new Date().toISOString();
  const db = getDb();
  db.transaction(() => {
    const result = db.prepare(
      `UPDATE project_payment_events
       SET status = 'rejected', rejected_by = ?, rejected_at = ?, rejection_reason = ?
       WHERE id = ? AND tenant_id = ? AND project_id = ? AND status = 'pending' AND voided_at IS NULL`,
    ).run(input.actorId, now, reason, input.paymentId, input.tenantId, input.projectId);
    if (result.changes !== 1) throw new RepositoryConflictError('只有待确认收款可以驳回');
    appendPaymentAudit({ ...input, action: 'reject', details: { reason } });
  })();
  return mapPayment(db.prepare('SELECT * FROM project_payment_events WHERE id = ?').get(input.paymentId) as PaymentRow);
}

export function voidProjectPayment(input: {
  tenantId: string;
  projectId: string;
  paymentId: string;
  reason: string;
  actorId: string;
}): ProjectPaymentEvent {
  const reason = optionalText(input.reason, '作废原因', 300);
  if (!reason) throw new RepositoryValidationError('请填写作废原因');
  assertTenantUser(input.tenantId, input.actorId);
  const db = getDb();
  db.transaction(() => {
    const result = db.prepare(
      `UPDATE project_payment_events
       SET voided_by = ?, voided_at = ?, void_reason = ?
       WHERE id = ? AND tenant_id = ? AND project_id = ? AND voided_at IS NULL`,
    ).run(input.actorId, new Date().toISOString(), reason, input.paymentId, input.tenantId, input.projectId);
    if (result.changes !== 1) throw new RepositoryConflictError('收款记录不存在或已作废');
    appendPaymentAudit({ ...input, action: 'void', details: { reason } });
  })();
  return mapPayment(db.prepare('SELECT * FROM project_payment_events WHERE id = ?').get(input.paymentId) as PaymentRow);
}

export function replaceProjectCommissionSplits(input: {
  tenantId: string;
  projectId: string;
  actorId: string;
  splits: Array<{ userId: string; contributionRole: CommissionContributionRole; ratioBps: number }>;
}): ProjectCommissionSplit[] {
  assertCommercialTermsMutable(input.tenantId, input.projectId);
  assertProject(input.tenantId, input.projectId);
  assertTenantUser(input.tenantId, input.actorId);
  const seen = new Set<string>();
  let totalRatio = 0;
  for (const split of input.splits) {
    assertTenantUser(input.tenantId, split.userId);
    if (!COMMISSION_CONTRIBUTION_ROLES.includes(split.contributionRole)) {
      throw new RepositoryValidationError('提成岗位无效');
    }
    if (!Number.isSafeInteger(split.ratioBps) || split.ratioBps <= 0 || split.ratioBps > 10000) {
      throw new RepositoryValidationError('提成比例必须在 0 到 100% 之间');
    }
    const key = `${split.userId}:${split.contributionRole}`;
    if (seen.has(key)) throw new RepositoryValidationError('同一人员和岗位不能重复分配');
    seen.add(key);
    totalRatio += split.ratioBps;
  }
  if (totalRatio > 10000) throw new RepositoryValidationError('个人提成比例合计不能超过 100%');
  const now = new Date().toISOString();
  const db = getDb();
  db.transaction(() => {
    db.prepare('DELETE FROM project_commission_splits WHERE tenant_id = ? AND project_id = ?')
      .run(input.tenantId, input.projectId);
    const insert = db.prepare(
      `INSERT INTO project_commission_splits (
        id, tenant_id, project_id, user_id, contribution_role, ratio_bps, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const split of input.splits) {
      insert.run(randomUUID(), input.tenantId, input.projectId, split.userId, split.contributionRole, split.ratioBps, input.actorId, now, now);
    }
  })();
  return listProjectCommissionSplits(input.tenantId, input.projectId);
}

export function listProjectCommissionSplits(tenantId: string, projectId: string): ProjectCommissionSplit[] {
  const card = getProjectCommercialCard(tenantId, projectId);
  const received = card ? confirmedReceivedCents(tenantId, projectId) : 0;
  const releasedBase = card ? Math.min(received, card.expectedAmountCents) : 0;
  const rows = getDb().prepare(
    `SELECT split.*, COALESCE(NULLIF(TRIM(user.display_name), ''), user.username) AS display_name
     FROM project_commission_splits split
     JOIN users user ON user.id = split.user_id AND user.tenant_id = split.tenant_id
     WHERE split.tenant_id = ? AND split.project_id = ?
     ORDER BY split.created_at, split.id`,
  ).all(tenantId, projectId) as Array<{
    id: string; tenant_id: string; project_id: string; user_id: string; contribution_role: CommissionContributionRole;
    ratio_bps: number; created_by: string; created_at: string; updated_at: string; display_name: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    tenantId: row.tenant_id,
    projectId: row.project_id,
    userId: row.user_id,
    userDisplayName: row.display_name,
    contributionRole: row.contribution_role,
    ratioBps: row.ratio_bps,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    fullAmountCents: card ? Math.floor(card.expectedAmountCents * row.ratio_bps / 10000) : 0,
    releasedAmountCents: Math.floor(releasedBase * row.ratio_bps / 10000),
  }));
}

export function getProjectCommercialSummary(tenantId: string, projectId: string): ProjectCommercialSummary {
  assertProject(tenantId, projectId);
  const card = getProjectCommercialCard(tenantId, projectId);
  const confirmedReceived = confirmedReceivedCents(tenantId, projectId);
  const pendingReceived = pendingReceivedCents(tenantId, projectId);
  const settled = Boolean(card && card.expectedAmountCents > 0 && confirmedReceived >= card.expectedAmountCents);
  const ratioBps = card && card.expectedAmountCents > 0 ? Math.min(10000, Math.round((confirmedReceived / card.expectedAmountCents) * 10000)) : 0;
  return {
    card,
    payments: listProjectPaymentEvents(tenantId, projectId),
    confirmedReceivedCents: confirmedReceived,
    pendingReceivedCents: pendingReceived,
    outstandingCents: card ? Math.max(0, card.expectedAmountCents - confirmedReceived) : 0,
    paymentRatioBps: ratioBps,
    isSettled: settled,
    issuanceReady: Boolean(!card || !card.requireFullPaymentBeforeIssuance || card.specialApprovedAt
      || confirmedReceived >= card.expectedAmountCents),
    splits: listProjectCommissionSplits(tenantId, projectId),
  };
}

export function setProjectCommercialException(input: {
  tenantId: string;
  projectId: string;
  approved: boolean;
  reason?: string;
  actorId: string;
}): ProjectCommercialCard {
  const card = getProjectCommercialCard(input.tenantId, input.projectId);
  if (!card) throw new RepositoryConflictError('请先设置项目商务卡');
  assertTenantUser(input.tenantId, input.actorId);
  const reason = input.approved ? optionalText(input.reason, '特批原因', 300) : null;
  if (input.approved && !reason) throw new RepositoryValidationError('请填写特批原因');
  getDb().prepare(
    `UPDATE project_commercial_cards
     SET special_approved_by = ?, special_approved_at = ?, special_approval_reason = ?, updated_at = ?
     WHERE tenant_id = ? AND project_id = ?`,
  ).run(input.approved ? input.actorId : null, input.approved ? new Date().toISOString() : null, reason, new Date().toISOString(), input.tenantId, input.projectId);
  return getProjectCommercialCard(input.tenantId, input.projectId)!;
}

export function assertIssuancePaymentReady(tenantId: string, projectId: string): void {
  const card = getProjectCommercialCard(tenantId, projectId);
  if (!card) return;
  if (!card.requireFullPaymentBeforeIssuance) return;
  if (card.specialApprovedAt) return;
  const confirmedSum = confirmedReceivedCents(tenantId, projectId);
  if (confirmedSum < card.expectedAmountCents) {
    throw new RepositoryConflictError('项目尚未足额回款且未特批放行，不能正式出具报告');
  }
}

export interface MonthlyCommercialExportRow {
  projectName: string;
  projectNumber: string | null;
  contractNumber: string;
  expectedAmountCents: number;
  receivedThisMonthCents: number;
  cumulativeReceivedCents: number;
  userDisplayName: string;
  contributionRole: CommissionContributionRole;
  ratioBps: number;
  commissionReleasedThisMonthCents: number;
}

export function listMonthlyCommercialExportRows(tenantId: string, month: string): MonthlyCommercialExportRow[] {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new RepositoryValidationError('月份格式应为 YYYY-MM');
  const [year, monthNumber] = month.split('-').map(Number);
  if (monthNumber < 1 || monthNumber > 12) throw new RepositoryValidationError('月份格式应为 YYYY-MM');
  const start = `${month}-01`;
  const end = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
  const cards = getDb().prepare(
    `SELECT card.*, project.name AS project_name, project.project_number
     FROM project_commercial_cards card
     JOIN projects project ON project.id = card.project_id AND project.tenant_id = card.tenant_id
     WHERE card.tenant_id = ?`,
  ).all(tenantId) as Array<CardRow & { project_name: string; project_number: string | null }>;
  const paymentRows = getDb().prepare(
    `SELECT project_id, received_at, amount_cents FROM project_payment_events
     WHERE tenant_id = ? AND voided_at IS NULL AND (status IS NULL OR status = 'confirmed')`,
  ).all(tenantId) as Array<{ project_id: string; received_at: string; amount_cents: number }>;
  const paymentsByProject = new Map<string, Array<{ receivedAt: string; amountCents: number }>>();
  for (const payment of paymentRows) {
    paymentsByProject.set(payment.project_id, [
      ...(paymentsByProject.get(payment.project_id) ?? []),
      { receivedAt: payment.received_at, amountCents: payment.amount_cents },
    ]);
  }
  const rows: MonthlyCommercialExportRow[] = [];
  for (const cardRow of cards) {
    const payments = paymentsByProject.get(cardRow.project_id) ?? [];
    const previousReceived = payments
      .filter((payment) => payment.receivedAt < start)
      .reduce((sum, payment) => sum + payment.amountCents, 0);
    const receivedThisMonth = payments
      .filter((payment) => payment.receivedAt >= start && payment.receivedAt < end)
      .reduce((sum, payment) => sum + payment.amountCents, 0);
    if (receivedThisMonth === 0) continue;
    const cumulativeReceived = previousReceived + receivedThisMonth;
    const splits = listProjectCommissionSplits(tenantId, cardRow.project_id);
    for (const split of splits) {
      const releaseBefore = Math.floor(Math.min(previousReceived, cardRow.expected_amount_cents) * split.ratioBps / 10000);
      const releaseAfter = Math.floor(Math.min(cumulativeReceived, cardRow.expected_amount_cents) * split.ratioBps / 10000);
      rows.push({
        projectName: cardRow.project_name,
        projectNumber: cardRow.project_number,
        contractNumber: cardRow.contract_number,
        expectedAmountCents: cardRow.expected_amount_cents,
        receivedThisMonthCents: receivedThisMonth,
        cumulativeReceivedCents: cumulativeReceived,
        userDisplayName: split.userDisplayName,
        contributionRole: split.contributionRole,
        ratioBps: split.ratioBps,
        commissionReleasedThisMonthCents: releaseAfter - releaseBefore,
      });
    }
  }
  return rows;
}
