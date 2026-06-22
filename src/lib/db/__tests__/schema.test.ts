import { afterEach, describe, expect, it } from 'vitest';
import { getDb } from '../index';

describe('database schema', () => {
    const ids = ['template-tenant-a', 'template-tenant-b', 'template-legacy'];

    afterEach(() => {
        const placeholders = ids.map(() => '?').join(', ');
        getDb().prepare(`DELETE FROM word_templates WHERE id IN (${placeholders})`).run(...ids);
    });

    it('adds tenant metadata to word templates', () => {
        const columns = getDb().prepare('PRAGMA table_info(word_templates)').all() as { name: string }[];
        expect(columns.some((column) => column.name === 'tenant_id')).toBe(true);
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
});
