import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { readFile, unlink } from 'fs/promises';
import path from 'path';
import { getDb } from '@/lib/db/index';

const WORD_DIR = path.join(process.cwd(), 'data', 'templates', 'word');

interface WordTemplateRow {
    id: string;
    name: string;
    original_name: string;
}

function getVisibleTemplate(templateId: string, tenantId: string): WordTemplateRow | undefined {
    return getDb().prepare(
        `SELECT id, name, original_name FROM word_templates
         WHERE id = ? AND (tenant_id = ? OR tenant_id IS NULL)`,
    ).get(templateId, tenantId) as WordTemplateRow | undefined;
}

export const GET = withAuth(async (
    _request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> },
) => {
    const { id: templateId } = await params;
    const template = getVisibleTemplate(templateId, session.tenantId);
    if (!template) {
        return NextResponse.json({ error: 'Template not found' }, { status: 404 });
    }

    try {
        const html = await readFile(path.join(WORD_DIR, `${templateId}.html`), 'utf-8');
        return new NextResponse(html, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
    } catch {
        return NextResponse.json({ error: 'Template HTML not found' }, { status: 404 });
    }
});

export const DELETE = withAuth(async (
    _request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> },
) => {
    const { id: templateId } = await params;
    const template = getVisibleTemplate(templateId, session.tenantId);
    if (!template) {
        return NextResponse.json({ error: 'Template not found' }, { status: 404 });
    }

    try { await unlink(path.join(WORD_DIR, `${templateId}.docx`)); } catch { /* ignore missing file */ }
    try { await unlink(path.join(WORD_DIR, `${templateId}.html`)); } catch { /* ignore missing file */ }

    getDb().prepare(
        `DELETE FROM word_templates
         WHERE id = ? AND (tenant_id = ? OR tenant_id IS NULL)`,
    ).run(templateId, session.tenantId);

    console.log(`[word-templates] Deleted: ${template.name}, user: ${session.username}`);
    return NextResponse.json({ ok: true, message: `Template "${template.name}" deleted` });
}, ['admin', 'manager']);
