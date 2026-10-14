/**
 * SQLite 建表 — CREATE TABLE IF NOT EXISTS
 *
 * 调用 initSchema() 确保所有表存在。
 */

import { getDb } from './index';
import { normalizeInstitutionName } from '../institution-name';

const TABLES_SQL = `
CREATE TABLE IF NOT EXISTS tenants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    normalized_name TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'valuer',
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    name TEXT NOT NULL,
    project_number TEXT,
    project_type TEXT NOT NULL DEFAULT 'real-estate',
    valuation_date TEXT NOT NULL,
    property_type TEXT NOT NULL DEFAULT '',
    gfa REAL,
    address TEXT NOT NULL DEFAULT '',
    valuation_methods TEXT NOT NULL DEFAULT '[]',
    sales_anchors TEXT NOT NULL DEFAULT '{}',
    sales_result TEXT NOT NULL DEFAULT '{}',
    valuation_conclusion TEXT NOT NULL DEFAULT '{}',
    extracted_metrics TEXT NOT NULL DEFAULT '{}',
    custom_fields TEXT NOT NULL DEFAULT '[]',
    template_id TEXT,
    report_content TEXT,
    status TEXT NOT NULL DEFAULT '{}',
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sheets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    method TEXT NOT NULL,
    data TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL,
    UNIQUE(tenant_id, project_id, method)
);

CREATE TABLE IF NOT EXISTS snapshots (
    snapshot_id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    project_name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    extracted_metrics TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    action TEXT NOT NULL,
    user_id TEXT NOT NULL,
    username TEXT NOT NULL,
    tenant_id TEXT NOT NULL,
    ip TEXT,
    detail TEXT,
    target_id TEXT,
    target_type TEXT
);

CREATE TABLE IF NOT EXISTS word_templates (
    id TEXT PRIMARY KEY,
    tenant_id TEXT,
    name TEXT NOT NULL,
    original_name TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    placeholders TEXT NOT NULL DEFAULT '[]',
    uploaded_by TEXT NOT NULL,
    uploaded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY,
    timestamps TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_failures (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL DEFAULT 0,
    last_failure TEXT,
    locked_until TEXT
);

CREATE TABLE IF NOT EXISTS solution_versions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    solution_key TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    version_number INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published', 'retired')),
    excel_metadata TEXT NOT NULL DEFAULT 'null',
    word_metadata TEXT NOT NULL DEFAULT 'null',
    contract_json TEXT NOT NULL DEFAULT '{}',
    preflight_json TEXT NOT NULL DEFAULT '[]',
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    published_by TEXT REFERENCES users(id),
    published_at TEXT,
    retired_at TEXT,
    UNIQUE(tenant_id, solution_key, version_number)
);

CREATE TABLE IF NOT EXISTS content_versions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    content_key TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL CHECK(category IN ('fixed', 'regional', 'market', 'method', 'policy')),
    region TEXT,
    property_type TEXT,
    effective_from TEXT,
    effective_to TEXT,
    body TEXT NOT NULL,
    version_number INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published', 'retired')),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    published_by TEXT REFERENCES users(id),
    published_at TEXT,
    retired_at TEXT,
    UNIQUE(tenant_id, content_key, version_number)
);

CREATE TABLE IF NOT EXISTS project_solution_bindings (
    project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    solution_version_id TEXT NOT NULL REFERENCES solution_versions(id),
    content_selection TEXT NOT NULL DEFAULT '[]',
    method_profile_id TEXT,
    method_selection TEXT NOT NULL DEFAULT '[]',
    method_reason TEXT,
    workflow_state TEXT NOT NULL DEFAULT 'working' CHECK(workflow_state IN (
        'working', 'review_pending', 'review_returned', 'final_pending',
        'final_returned', 'approved', 'issued', 'invalidated'
    )),
    bound_by TEXT NOT NULL REFERENCES users(id),
    bound_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS submission_packages (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    sequence INTEGER NOT NULL,
    stage TEXT NOT NULL CHECK(stage IN ('review', 'final_review', 'issuance')),
    status TEXT NOT NULL CHECK(status IN ('submitted', 'returned', 'approved', 'issued', 'invalidated')),
    actor_id TEXT NOT NULL REFERENCES users(id),
    actor_role TEXT NOT NULL,
    assignee_id TEXT REFERENCES users(id),
    assigned_by TEXT REFERENCES users(id),
    assigned_at TEXT,
    solution_version_id TEXT NOT NULL REFERENCES solution_versions(id),
    content_selection TEXT NOT NULL DEFAULT '[]',
    method_profile_id TEXT,
    method_selection TEXT NOT NULL DEFAULT '[]',
    method_reason TEXT,
    calculation_hash TEXT NOT NULL,
    report_hash TEXT NOT NULL,
    base_calculation_hash TEXT,
    base_report_hash TEXT,
    package_path TEXT NOT NULL,
    extraction_json TEXT NOT NULL DEFAULT '{}',
    preflight_json TEXT NOT NULL DEFAULT '{}',
    review_metadata TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(tenant_id, project_id, sequence)
);

CREATE TABLE IF NOT EXISTS review_return_artifacts (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    source_submission_package_id TEXT NOT NULL UNIQUE REFERENCES submission_packages(id) ON DELETE CASCADE,
    stage TEXT NOT NULL CHECK(stage IN ('review', 'final_review')),
    reviewer_id TEXT NOT NULL REFERENCES users(id),
    base_calculation_hash TEXT NOT NULL,
    base_report_hash TEXT NOT NULL,
    reviewed_calculation_hash TEXT NOT NULL,
    reviewed_report_hash TEXT NOT NULL,
    manifest_hash TEXT NOT NULL,
    package_path TEXT NOT NULL,
    reviewed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS review_issues (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    submission_package_id TEXT NOT NULL REFERENCES submission_packages(id) ON DELETE CASCADE,
    stage TEXT NOT NULL CHECK(stage IN ('review', 'final_review', 'issuance')),
    target_type TEXT NOT NULL CHECK(target_type IN ('report', 'calculation', 'general')),
    target_ref TEXT,
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'resolved')),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    resolved_by TEXT REFERENCES users(id),
    resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS workflow_events (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    submission_package_id TEXT REFERENCES submission_packages(id) ON DELETE SET NULL,
    event_type TEXT NOT NULL,
    from_state TEXT,
    to_state TEXT,
    actor_id TEXT NOT NULL REFERENCES users(id),
    actor_role TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS organization_units (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    parent_id TEXT REFERENCES organization_units(id) ON DELETE RESTRICT,
    manager_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_organization_memberships (
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    organization_unit_id TEXT NOT NULL REFERENCES organization_units(id) ON DELETE RESTRICT,
    assigned_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_business_roles (
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_key TEXT NOT NULL CHECK(role_key IN ('valuer', 'reviewer', 'final_reviewer', 'institution_viewer', 'finance')),
    assigned_at TEXT NOT NULL,
    PRIMARY KEY (tenant_id, user_id, role_key)
);

CREATE TABLE IF NOT EXISTS project_commercial_cards (
    project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    contract_number TEXT NOT NULL DEFAULT '',
    pricing_source TEXT NOT NULL DEFAULT '',
    expected_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK(expected_amount_cents >= 0),
    due_date TEXT,
    require_full_payment_before_issuance INTEGER NOT NULL DEFAULT 1 CHECK(require_full_payment_before_issuance IN (0, 1)),
    special_approved_by TEXT REFERENCES users(id),
    special_approved_at TEXT,
    special_approval_reason TEXT,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_payment_events (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
    received_at TEXT NOT NULL,
    reference_number TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('pending', 'confirmed', 'rejected')),
    confirmed_by TEXT REFERENCES users(id),
    confirmed_at TEXT,
    rejected_by TEXT REFERENCES users(id),
    rejected_at TEXT,
    rejection_reason TEXT,
    voided_by TEXT REFERENCES users(id),
    voided_at TEXT,
    void_reason TEXT
);

CREATE TABLE IF NOT EXISTS project_commission_splits (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id),
    contribution_role TEXT NOT NULL,
    ratio_bps INTEGER NOT NULL CHECK(ratio_bps > 0 AND ratio_bps <= 10000),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, user_id, contribution_role)
);

CREATE TABLE IF NOT EXISTS ai_service_settings (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    scope TEXT NOT NULL CHECK(scope IN ('institution', 'personal')),
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL DEFAULT 'openai',
    base_url TEXT NOT NULL DEFAULT 'https://api.openai.com/v1',
    model TEXT NOT NULL,
    encrypted_api_key TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK(
        (scope = 'institution' AND user_id IS NULL)
        OR (scope = 'personal' AND user_id IS NOT NULL)
    )
);

CREATE TABLE IF NOT EXISTS ai_review_policies (
    tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    require_before_review INTEGER NOT NULL DEFAULT 1,
    allow_personal_service INTEGER NOT NULL DEFAULT 1,
    updated_by TEXT NOT NULL REFERENCES users(id),
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_review_runs (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    requested_by TEXT NOT NULL REFERENCES users(id),
    calculation_hash TEXT NOT NULL,
    report_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('running', 'completed', 'failed')),
    service_scope TEXT CHECK(service_scope IN ('institution', 'personal')),
    provider TEXT,
    model TEXT,
    local_findings_json TEXT NOT NULL DEFAULT '[]',
    ai_findings_json TEXT NOT NULL DEFAULT '[]',
    handling_json TEXT NOT NULL DEFAULT '{}',
    error_message TEXT,
    usage_json TEXT NOT NULL DEFAULT '{}',
    rules_version TEXT NOT NULL,
    started_at TEXT NOT NULL,
    completed_at TEXT
);

CREATE TABLE IF NOT EXISTS contract_number_rules (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    prefix TEXT NOT NULL DEFAULT 'HT',
    include_year INTEGER NOT NULL DEFAULT 1,
    include_month INTEGER NOT NULL DEFAULT 1,
    date_format TEXT NOT NULL DEFAULT 'YYYYMM' CHECK(date_format IN ('YYYY', 'YYYYMM', 'YYYYMMDD', 'NONE')),
    seq_digits INTEGER NOT NULL DEFAULT 3,
    reset_cycle TEXT NOT NULL DEFAULT 'month' CHECK(reset_cycle IN ('year', 'month', 'never')),
    current_seq INTEGER NOT NULL DEFAULT 0,
    last_seq_date TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(tenant_id)
);

CREATE TABLE IF NOT EXISTS contract_templates (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'business',
    description TEXT,
    content_template TEXT NOT NULL DEFAULT '',
    file_path TEXT,
    file_name TEXT,
    file_size INTEGER CHECK(file_size IS NULL OR file_size >= 0),
    number_prefix TEXT NOT NULL DEFAULT 'HT',
    date_format TEXT NOT NULL DEFAULT 'YYYYMM' CHECK(date_format IN ('YYYY', 'YYYYMM', 'YYYYMMDD', 'NONE')),
    seq_digits INTEGER NOT NULL DEFAULT 3 CHECK(seq_digits BETWEEN 1 AND 10),
    reset_cycle TEXT NOT NULL DEFAULT 'month' CHECK(reset_cycle IN ('year', 'month', 'never')),
    current_seq INTEGER NOT NULL DEFAULT 0,
    last_seq_date TEXT,
    is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0, 1)),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_contracts (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    template_id TEXT REFERENCES contract_templates(id),
    contract_type TEXT NOT NULL DEFAULT 'business',
    contract_number TEXT,
    contract_name TEXT NOT NULL,
    client_name TEXT NOT NULL,
    client_contact TEXT,
    client_phone TEXT,
    valuation_target TEXT,
    valuation_purpose TEXT,
    expected_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK(expected_amount_cents >= 0),
    content_body TEXT NOT NULL DEFAULT '',
    file_path TEXT,
    file_name TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'approving', 'approved', 'archived', 'rejected')),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    approved_by TEXT REFERENCES users(id),
    approved_at TEXT,
    rejection_reason TEXT,
    signed_date TEXT,
    archive_file_name TEXT,
    archive_file_url TEXT,
    archived_by TEXT REFERENCES users(id),
    archived_at TEXT
);

CREATE TABLE IF NOT EXISTS contract_events (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    contract_id TEXT NOT NULL REFERENCES project_contracts(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    actor_id TEXT NOT NULL REFERENCES users(id),
    from_status TEXT,
    to_status TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_materials (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    file_name TEXT NOT NULL,
    storage_key TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL CHECK(size_bytes >= 0),
    sha256 TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'other' CHECK(category IN ('ownership', 'contract', 'survey', 'market', 'calculation', 'other')),
    remark TEXT,
    status TEXT NOT NULL DEFAULT 'ready' CHECK(status IN ('ready', 'retired')),
    replaces_material_id TEXT,
    uploaded_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    retired_at TEXT,
    retired_by TEXT,
    FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_project_materials_lookup
    ON project_materials(tenant_id, project_id, status);
CREATE INDEX IF NOT EXISTS idx_project_materials_sha
    ON project_materials(tenant_id, sha256);

CREATE INDEX IF NOT EXISTS idx_solution_versions_tenant_status
    ON solution_versions(tenant_id, status, updated_at);
CREATE INDEX IF NOT EXISTS idx_content_versions_tenant_filters
    ON content_versions(tenant_id, status, category, region, property_type);
CREATE INDEX IF NOT EXISTS idx_project_bindings_tenant
    ON project_solution_bindings(tenant_id, project_id);
CREATE INDEX IF NOT EXISTS idx_submission_packages_project
    ON submission_packages(tenant_id, project_id, sequence);
CREATE INDEX IF NOT EXISTS idx_review_return_artifacts_project
    ON review_return_artifacts(tenant_id, project_id, reviewed_at);
CREATE INDEX IF NOT EXISTS idx_review_return_artifacts_source
    ON review_return_artifacts(tenant_id, source_submission_package_id);
CREATE INDEX IF NOT EXISTS idx_review_issues_submission
    ON review_issues(tenant_id, submission_package_id, status);
CREATE INDEX IF NOT EXISTS idx_workflow_events_project
    ON workflow_events(tenant_id, project_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_service_institution
    ON ai_service_settings(tenant_id) WHERE scope = 'institution';
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_service_personal
    ON ai_service_settings(tenant_id, user_id) WHERE scope = 'personal';
CREATE INDEX IF NOT EXISTS idx_ai_review_runs_project
    ON ai_review_runs(tenant_id, project_id, started_at);
CREATE INDEX IF NOT EXISTS idx_organization_units_tenant
    ON organization_units(tenant_id, parent_id, is_active);
CREATE INDEX IF NOT EXISTS idx_organization_memberships_unit
    ON user_organization_memberships(tenant_id, organization_unit_id);
CREATE INDEX IF NOT EXISTS idx_user_business_roles_user
    ON user_business_roles(tenant_id, user_id, role_key);
CREATE INDEX IF NOT EXISTS idx_commercial_cards_tenant_due
    ON project_commercial_cards(tenant_id, due_date);
CREATE INDEX IF NOT EXISTS idx_payment_events_project_date
    ON project_payment_events(tenant_id, project_id, received_at);
CREATE INDEX IF NOT EXISTS idx_commission_splits_project
    ON project_commission_splits(tenant_id, project_id);
CREATE INDEX IF NOT EXISTS idx_contract_events_contract
    ON contract_events(tenant_id, project_id, contract_id, created_at);
`;

export function runAddColumnMigration(db: { exec(sql: string): unknown }, sql: string): void {
    try {
        db.exec(sql);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const code = (error as { code?: string } | null)?.code;
        if (code === 'SQLITE_ERROR' && /duplicate column name/i.test(message)) return;
        throw error;
    }
}

export function initSchema(): void {
    const db = getDb();
    db.exec(TABLES_SQL);
    // 增量迁移 — 若列已存在则跳过
    const migrations = [
        `ALTER TABLE projects ADD COLUMN basic_info TEXT NOT NULL DEFAULT '{}'`,
        `ALTER TABLE word_templates ADD COLUMN template_type TEXT NOT NULL DEFAULT 'market-value'`,
        `ALTER TABLE word_templates ADD COLUMN tenant_id TEXT`,
        // 安全加固：添加 user_id 外键（数据隔离红线）
        `ALTER TABLE projects ADD COLUMN user_id TEXT REFERENCES users(id)`,
        `ALTER TABLE projects ADD COLUMN valuation_conclusion TEXT NOT NULL DEFAULT '{}'`,
        `ALTER TABLE users ADD COLUMN display_name TEXT`,
        `ALTER TABLE tenants ADD COLUMN normalized_name TEXT`,
        `ALTER TABLE project_solution_bindings ADD COLUMN method_profile_id TEXT`,
        `ALTER TABLE project_solution_bindings ADD COLUMN method_selection TEXT NOT NULL DEFAULT '[]'`,
        `ALTER TABLE project_solution_bindings ADD COLUMN method_reason TEXT`,
        `ALTER TABLE submission_packages ADD COLUMN method_profile_id TEXT`,
        `ALTER TABLE submission_packages ADD COLUMN method_selection TEXT NOT NULL DEFAULT '[]'`,
        `ALTER TABLE submission_packages ADD COLUMN method_reason TEXT`,
        `ALTER TABLE submission_packages ADD COLUMN assignee_id TEXT REFERENCES users(id)`,
        `ALTER TABLE submission_packages ADD COLUMN assigned_by TEXT REFERENCES users(id)`,
        `ALTER TABLE submission_packages ADD COLUMN assigned_at TEXT`,
        `ALTER TABLE ai_review_runs ADD COLUMN usage_json TEXT NOT NULL DEFAULT '{}'`,
        `ALTER TABLE projects ADD COLUMN organization_unit_id TEXT REFERENCES organization_units(id)`,
    ];
    for (const sql of migrations) {
        runAddColumnMigration(db, sql);
    }

    // 扩展业务身份时重建旧表的 CHECK 约束，保留已有成员身份记录。
    db.transaction(() => {
        const definition = db.prepare(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'user_business_roles'",
        ).get() as { sql: string } | undefined;
        if (definition?.sql && !definition.sql.includes("'finance'")) {
            db.exec(`
                DROP INDEX IF EXISTS idx_user_business_roles_user;
                ALTER TABLE user_business_roles RENAME TO user_business_roles_legacy;
                CREATE TABLE user_business_roles (
                    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    role_key TEXT NOT NULL CHECK(role_key IN ('valuer', 'reviewer', 'final_reviewer', 'institution_viewer', 'finance')),
                    assigned_at TEXT NOT NULL,
                    PRIMARY KEY (tenant_id, user_id, role_key)
                );
                INSERT INTO user_business_roles (tenant_id, user_id, role_key, assigned_at)
                    SELECT tenant_id, user_id, role_key, assigned_at FROM user_business_roles_legacy;
                DROP TABLE user_business_roles_legacy;
                CREATE INDEX idx_user_business_roles_user
                    ON user_business_roles(tenant_id, user_id, role_key);
            `);
        }
    }).immediate();

    // 回填已有数据的 user_id（通过 created_by 反查 users 表）
    {
        db.exec(`
            UPDATE projects SET user_id = (
                SELECT u.id FROM users u WHERE u.username = projects.created_by
            ) WHERE user_id IS NULL
        `);
    }
    {
        db.exec('CREATE INDEX IF NOT EXISTS idx_word_templates_tenant ON word_templates(tenant_id, uploaded_at)');
    }
    {
        db.exec('CREATE INDEX IF NOT EXISTS idx_submission_packages_assignee ON submission_packages(tenant_id, assignee_id, status, stage)');
    }
    {
        const now = new Date().toISOString();
        db.prepare(
            `INSERT OR IGNORE INTO organization_units
             (id, tenant_id, name, parent_id, manager_user_id, is_active, created_at, updated_at)
             SELECT 'default:' || id, id, '未分配部门', NULL, NULL, 1, ?, ? FROM tenants`,
        ).run(now, now);
        db.prepare(
            `INSERT OR IGNORE INTO user_organization_memberships
             (tenant_id, user_id, organization_unit_id, assigned_at)
             SELECT tenant_id, id, 'default:' || tenant_id, ? FROM users`,
        ).run(now);
        db.prepare(
            `INSERT OR IGNORE INTO user_business_roles (tenant_id, user_id, role_key, assigned_at)
             SELECT tenant_id, id,
                CASE role WHEN 'manager' THEN 'final_reviewer' WHEN 'reviewer' THEN 'reviewer' ELSE 'valuer' END,
                ? FROM users`,
        ).run(now);
        db.prepare(
            `UPDATE projects
             SET organization_unit_id = (
                SELECT membership.organization_unit_id
                FROM user_organization_memberships membership
                WHERE membership.tenant_id = projects.tenant_id
                  AND membership.user_id = projects.user_id
             )
             WHERE organization_unit_id IS NULL`,
        ).run();
        db.exec('CREATE INDEX IF NOT EXISTS idx_projects_organization_unit ON projects(tenant_id, organization_unit_id, updated_at)');
    }
    {
        const tenants = db.prepare(
            'SELECT id, name, normalized_name FROM tenants ORDER BY created_at, id',
        ).all() as Array<{ id: string; name: string; normalized_name: string | null }>;
        const used = new Set<string>();
        const update = db.prepare('UPDATE tenants SET normalized_name = ? WHERE id = ?');
        for (const tenant of tenants) {
            let normalizedName = tenant.normalized_name || normalizeInstitutionName(tenant.name);
            if (used.has(normalizedName)) normalizedName = `${normalizedName}#legacy:${tenant.id}`;
            used.add(normalizedName);
            if (tenant.normalized_name !== normalizedName) update.run(normalizedName, tenant.id);
        }
        db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_tenants_normalized_name
                 ON tenants(normalized_name) WHERE normalized_name IS NOT NULL`);
    }
    {
        const columns = db.prepare("PRAGMA table_info(project_payment_events)").all() as Array<{ name: string }>;
        const colNames = new Set(columns.map((c) => c.name));
        if (!colNames.has('status')) {
            db.exec("ALTER TABLE project_payment_events ADD COLUMN status TEXT NOT NULL DEFAULT 'confirmed'");
        }
        if (!colNames.has('confirmed_by')) {
            db.exec("ALTER TABLE project_payment_events ADD COLUMN confirmed_by TEXT");
        }
        if (!colNames.has('confirmed_at')) {
            db.exec("ALTER TABLE project_payment_events ADD COLUMN confirmed_at TEXT");
        }
        if (!colNames.has('rejected_by')) {
            db.exec("ALTER TABLE project_payment_events ADD COLUMN rejected_by TEXT");
        }
        if (!colNames.has('rejected_at')) {
            db.exec("ALTER TABLE project_payment_events ADD COLUMN rejected_at TEXT");
        }
        if (!colNames.has('rejection_reason')) {
            db.exec("ALTER TABLE project_payment_events ADD COLUMN rejection_reason TEXT");
        }
    }
    {
        const ruleCols = db.prepare("PRAGMA table_info(contract_number_rules)").all() as Array<{ name: string }>;
        if (!ruleCols.some((column) => column.name === 'date_format')) {
            db.exec("ALTER TABLE contract_number_rules ADD COLUMN date_format TEXT NOT NULL DEFAULT 'YYYYMM'");
            db.exec(`UPDATE contract_number_rules
                     SET date_format = CASE
                         WHEN include_year = 1 AND include_month = 1 THEN 'YYYYMM'
                         WHEN include_year = 1 THEN 'YYYY'
                         WHEN include_year = 0 AND include_month = 0 THEN 'NONE'
                         ELSE 'YYYYMM'
                     END`);
        }

        const ctCols = db.prepare("PRAGMA table_info(contract_templates)").all() as Array<{ name: string }>;
        const ctColNames = new Set(ctCols.map((c) => c.name));
        if (!ctColNames.has('category')) {
            db.exec("ALTER TABLE contract_templates ADD COLUMN category TEXT NOT NULL DEFAULT 'business'");
        }
        if (!ctColNames.has('file_path')) {
            db.exec("ALTER TABLE contract_templates ADD COLUMN file_path TEXT");
        }
        if (!ctColNames.has('file_name')) {
            db.exec("ALTER TABLE contract_templates ADD COLUMN file_name TEXT");
        }
        if (!ctColNames.has('file_size')) {
            db.exec("ALTER TABLE contract_templates ADD COLUMN file_size INTEGER");
        }
        if (!ctColNames.has('number_prefix')) {
            db.exec("ALTER TABLE contract_templates ADD COLUMN number_prefix TEXT NOT NULL DEFAULT 'HT'");
        }
        if (!ctColNames.has('date_format')) {
            db.exec("ALTER TABLE contract_templates ADD COLUMN date_format TEXT NOT NULL DEFAULT 'YYYYMM'");
        }
        if (!ctColNames.has('seq_digits')) {
            db.exec("ALTER TABLE contract_templates ADD COLUMN seq_digits INTEGER NOT NULL DEFAULT 3");
        }
        if (!ctColNames.has('reset_cycle')) {
            db.exec("ALTER TABLE contract_templates ADD COLUMN reset_cycle TEXT NOT NULL DEFAULT 'month'");
        }
        if (!ctColNames.has('current_seq')) {
            db.exec("ALTER TABLE contract_templates ADD COLUMN current_seq INTEGER NOT NULL DEFAULT 0");
        }
        if (!ctColNames.has('last_seq_date')) {
            db.exec("ALTER TABLE contract_templates ADD COLUMN last_seq_date TEXT");
        }

        const pcCols = db.prepare("PRAGMA table_info(project_contracts)").all() as Array<{ name: string }>;
        const pcColNames = new Set(pcCols.map((c) => c.name));
        if (!pcColNames.has('contract_type')) {
            db.exec("ALTER TABLE project_contracts ADD COLUMN contract_type TEXT NOT NULL DEFAULT 'business'");
        }
        if (!pcColNames.has('file_path')) {
            db.exec("ALTER TABLE project_contracts ADD COLUMN file_path TEXT");
        }
        if (!pcColNames.has('file_name')) {
            db.exec("ALTER TABLE project_contracts ADD COLUMN file_name TEXT");
        }

        const duplicate = db.prepare(`
            SELECT tenant_id, contract_number
            FROM project_contracts
            WHERE contract_number IS NOT NULL AND contract_number <> ''
            GROUP BY tenant_id, contract_number
            HAVING COUNT(*) > 1
            LIMIT 1
        `).get() as { tenant_id: string; contract_number: string } | undefined;
        if (duplicate) {
            console.error(
                `Contract number uniqueness migration skipped: duplicate ${duplicate.contract_number} in tenant ${duplicate.tenant_id}`,
            );
        } else {
            db.exec('DROP INDEX IF EXISTS idx_project_contracts_tenant_number');
            db.exec(`CREATE UNIQUE INDEX idx_project_contracts_tenant_number
                     ON project_contracts(tenant_id, contract_number)
                     WHERE contract_number IS NOT NULL AND contract_number <> ''`);
        }
        db.exec(`CREATE INDEX IF NOT EXISTS idx_project_contracts_tenant_project
                 ON project_contracts(tenant_id, project_id, created_at)`);
        db.exec(`CREATE INDEX IF NOT EXISTS idx_contract_templates_tenant
                 ON contract_templates(tenant_id, is_default, created_at)`);
    }
}
