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
`;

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
    ];
    for (const sql of migrations) {
        try { db.exec(sql); } catch { /* 列已存在 */ }
    }

    // 回填已有数据的 user_id（通过 created_by 反查 users 表）
    try {
        db.exec(`
            UPDATE projects SET user_id = (
                SELECT u.id FROM users u WHERE u.username = projects.created_by
            ) WHERE user_id IS NULL
        `);
    } catch { /* 回填失败不阻塞启动 */ }
    try {
        db.exec('CREATE INDEX IF NOT EXISTS idx_word_templates_tenant ON word_templates(tenant_id, uploaded_at)');
    } catch { /* index creation should not block startup */ }
    try {
        db.exec('CREATE INDEX IF NOT EXISTS idx_submission_packages_assignee ON submission_packages(tenant_id, assignee_id, status, stage)');
    } catch { /* index creation should not block startup */ }
    try {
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
    } catch { /* tenant-name migration should not block startup */ }
}
