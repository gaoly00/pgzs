import { afterEach, describe, expect, it } from 'vitest';
import { getDb } from '../index';
import { runAddColumnMigration } from '../schema';

describe('database schema', () => {
    const ids = ['template-tenant-a', 'template-tenant-b', 'template-legacy'];

    afterEach(() => {
        const placeholders = ids.map(() => '?').join(', ');
        getDb().prepare(`DELETE FROM word_templates WHERE id IN (${placeholders})`).run(...ids);
    });

    it('adds a unique normalized institution name index', () => {
        const db = getDb();
        const columns = db.prepare('PRAGMA table_info(tenants)').all() as { name: string }[];
        const indexes = db.prepare('PRAGMA index_list(tenants)').all() as { name: string; unique: number }[];
        expect(columns.some((column) => column.name === 'normalized_name')).toBe(true);
        expect(indexes).toContainEqual(expect.objectContaining({
            name: 'idx_tenants_normalized_name',
            unique: 1,
        }));
    });

    it('adds the optional user display name column', () => {
        const columns = getDb().prepare('PRAGMA table_info(users)').all() as { name: string }[];
        expect(columns.some((column) => column.name === 'display_name')).toBe(true);
    });

    it('creates organization, membership, and business identity storage', () => {
        const db = getDb();
        for (const table of ['organization_units', 'user_organization_memberships', 'user_business_roles']) {
            const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
            expect(row).toBeTruthy();
        }
        const projectColumns = db.prepare('PRAGMA table_info(projects)').all() as { name: string }[];
        expect(projectColumns.some((column) => column.name === 'organization_unit_id')).toBe(true);
    });

    it('creates the minimal commercial card storage and accepts the finance identity', () => {
        const db = getDb();
        for (const table of ['project_commercial_cards', 'project_payment_events', 'project_commission_splits']) {
            const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
            expect(row).toBeTruthy();
        }
        const definition = db.prepare(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'user_business_roles'",
        ).get() as { sql: string };
        expect(definition.sql).toContain("'finance'");
    });

    it('adds tenant metadata to word templates', () => {
        const columns = getDb().prepare('PRAGMA table_info(word_templates)').all() as { name: string }[];
        expect(columns.some((column) => column.name === 'tenant_id')).toBe(true);
    });

    it('adds method profile metadata to bindings and submissions', () => {
        const db = getDb();
        const bindingColumns = db.prepare('PRAGMA table_info(project_solution_bindings)').all() as { name: string }[];
        const submissionColumns = db.prepare('PRAGMA table_info(submission_packages)').all() as { name: string }[];
        for (const name of ['method_profile_id', 'method_selection', 'method_reason']) {
            expect(bindingColumns.some((column) => column.name === name)).toBe(true);
            expect(submissionColumns.some((column) => column.name === name)).toBe(true);
        }
    });

    it('adds submission assignment metadata and its lookup index', () => {
        const db = getDb();
        const columns = db.prepare('PRAGMA table_info(submission_packages)').all() as { name: string }[];
        const indexes = db.prepare('PRAGMA index_list(submission_packages)').all() as { name: string }[];
        for (const name of ['assignee_id', 'assigned_by', 'assigned_at']) {
            expect(columns.some((column) => column.name === name)).toBe(true);
        }
        expect(indexes).toContainEqual(expect.objectContaining({
            name: 'idx_submission_packages_assignee',
        }));
    });

    it('creates immutable review return artifact storage', () => {
        const db = getDb();
        const columns = db.prepare('PRAGMA table_info(review_return_artifacts)').all() as { name: string }[];
        const indexes = db.prepare('PRAGMA index_list(review_return_artifacts)').all() as { name: string }[];
        for (const name of [
            'source_submission_package_id',
            'base_calculation_hash',
            'base_report_hash',
            'reviewed_calculation_hash',
            'reviewed_report_hash',
            'manifest_hash',
            'package_path',
        ]) {
            expect(columns.some((column) => column.name === name)).toBe(true);
        }
        expect(indexes).toContainEqual(expect.objectContaining({
            name: 'idx_review_return_artifacts_project',
        }));
    });

    it('creates contract management tables and supports template and project contract fields', () => {
        const db = getDb();
        for (const table of ['contract_number_rules', 'contract_templates', 'project_contracts', 'contract_events']) {
            const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
            expect(row).toBeTruthy();
        }
        const templateCols = db.prepare('PRAGMA table_info(contract_templates)').all() as { name: string }[];
        expect(templateCols.some((c) => c.name === 'category')).toBe(true);
        expect(templateCols.some((c) => c.name === 'file_path')).toBe(true);
        expect(templateCols.some((c) => c.name === 'date_format')).toBe(true);

        const ruleCols = db.prepare('PRAGMA table_info(contract_number_rules)').all() as { name: string }[];
        expect(ruleCols.some((c) => c.name === 'date_format')).toBe(true);

        const projectContractCols = db.prepare('PRAGMA table_info(project_contracts)').all() as { name: string }[];
        expect(projectContractCols.some((c) => c.name === 'contract_type')).toBe(true);
        expect(projectContractCols.some((c) => c.name === 'file_path')).toBe(true);
        const contractIndexes = db.prepare('PRAGMA index_list(project_contracts)').all() as { name: string; unique: number }[];
        expect(contractIndexes).toContainEqual(expect.objectContaining({
            name: 'idx_project_contracts_tenant_number',
            unique: 1,
        }));
    });

    it('filters word templates by tenant while keeping legacy templates visible', () => {
        const db = getDb();
        const now = new Date().toISOString();

        const insert = db.prepare(
            `INSERT OR REPLACE INTO word_templates
             (id, tenant_id, name, original_name, size, placeholders, template_type, uploaded_by, uploaded_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );

        insert.run('template-tenant-a', 'tenant-a', 'Tenant A Template', 'a.docx', 10, '[]', 'market_value', 'tester', now);
        insert.run('template-tenant-b', 'tenant-b', 'Tenant B Template', 'b.docx', 10, '[]', 'market_value', 'tester', now);
        insert.run('template-legacy', null, 'Legacy Template', 'legacy.docx', 10, '[]', 'market_value', 'tester', now);

        const visible = db.prepare(
            `SELECT id FROM word_templates
             WHERE (tenant_id = ? OR tenant_id IS NULL)
             AND id IN (?, ?, ?)
             ORDER BY id ASC`,
        ).all('tenant-a', ...ids) as { id: string }[];

        expect(visible.map((row) => row.id)).toEqual(['template-legacy', 'template-tenant-a']);
    });

    it('ignores only duplicate-column migrations and rethrows other failures', () => {
        expect(() => runAddColumnMigration({
            exec: () => { throw Object.assign(new Error('duplicate column name: display_name'), { code: 'SQLITE_ERROR' }); },
        }, 'ALTER TABLE users ADD COLUMN display_name TEXT')).not.toThrow();

        expect(() => runAddColumnMigration({
            exec: () => { throw new Error('disk I/O error'); },
        }, 'ALTER TABLE users ADD COLUMN display_name TEXT')).toThrow('disk I/O error');

        expect(() => runAddColumnMigration({
            exec: () => { throw Object.assign(new Error('duplicate column name: display_name'), { code: 'SQLITE_IOERR' }); },
        }, 'ALTER TABLE users ADD COLUMN display_name TEXT')).toThrow('duplicate column name');
    });
});
