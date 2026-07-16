import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { mkdir, writeFile } from 'fs/promises';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '@/lib/db/index';

const WORD_DIR = path.join(process.cwd(), 'data', 'templates', 'word');

interface WordTemplateRow {
    id: string;
    name: string;
    original_name: string;
    placeholders: string;
    size: number;
    uploaded_at: string;
    uploaded_by: string;
    template_type?: string;
}

function parsePlaceholders(value: string): string[] {
    try {
        const parsed = JSON.parse(value || '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function normalizeTemplateType(value?: string): string {
    if (value === 'market_value') return 'market-value';
    if (value === 'market_rent') return 'rent-evaluation';
    if (value === 'tax_assessment') return 'land-value-added-tax';
    return value || 'market-value';
}

function rowToTemplate(row: WordTemplateRow) {
    return {
        id: row.id,
        name: row.name,
        fileName: row.original_name,
        placeholders: parsePlaceholders(row.placeholders),
        fileSizeBytes: row.size,
        uploadedAt: row.uploaded_at,
        updatedAt: row.uploaded_at,
        uploadedBy: row.uploaded_by,
        templateType: normalizeTemplateType(row.template_type),
    };
}

function isZipBasedDocx(buffer: Buffer): boolean {
    return buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

export const GET = withAuth(async (_request: NextRequest, session) => {
    const db = getDb();
    const rows = db.prepare(
        `SELECT * FROM word_templates
         WHERE tenant_id = ? OR tenant_id IS NULL
         ORDER BY uploaded_at DESC`,
    ).all(session.tenantId) as WordTemplateRow[];

    return NextResponse.json({ templates: rows.map(rowToTemplate) });
});

export const POST = withAuth(async (request: NextRequest, session) => {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
        return NextResponse.json({ error: 'Missing file' }, { status: 400 });
    }
    if (!file.name.endsWith('.docx')) {
        return NextResponse.json({ error: 'Only .docx files are supported' }, { status: 400 });
    }
    if (file.size > 10 * 1024 * 1024) {
        return NextResponse.json({ error: 'File is too large. Maximum size is 10MB' }, { status: 400 });
    }

    await mkdir(WORD_DIR, { recursive: true });

    const buffer = Buffer.from(await file.arrayBuffer());
    if (!isZipBasedDocx(buffer)) {
        return NextResponse.json({
            error: '请上传真正的 .docx 文件。当前文件像是 .doc / WPS 97-2003 格式或被改了后缀，请用 Word/WPS 另存为“Word 文档（*.docx）”后再上传。',
        }, { status: 400 });
    }

    const templateId = uuidv4();
    const filePath = path.join(WORD_DIR, `${templateId}.docx`);
    await writeFile(filePath, buffer);

    let placeholders: string[] = [];
    let htmlContent = '';
    try {
        const mammoth = await import('mammoth');
        const result = await mammoth.default.convertToHtml({ buffer });
        htmlContent = result.value;

        const regex = /\{\{(\w+)\}\}/g;
        const found = new Set<string>();
        let match: RegExpExecArray | null;
        while ((match = regex.exec(htmlContent)) !== null) {
            found.add(match[1]);
        }
        placeholders = Array.from(found);
    } catch (parseErr) {
        console.warn('[word-templates] Placeholder extraction failed; template was still saved:', parseErr);
    }

    if (htmlContent) {
        await writeFile(path.join(WORD_DIR, `${templateId}.html`), htmlContent, 'utf-8');
    }

    const templateType = normalizeTemplateType(String(formData.get('templateType') || 'market-value'));
    const db = getDb();
    const now = new Date().toISOString();

    db.prepare(
        `INSERT INTO word_templates
         (id, tenant_id, name, original_name, size, placeholders, template_type, uploaded_by, uploaded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
        templateId,
        session.tenantId,
        file.name.replace('.docx', ''),
        file.name,
        file.size,
        JSON.stringify(placeholders),
        templateType,
        session.username,
        now,
    );

    const template = {
        id: templateId,
        name: file.name.replace('.docx', ''),
        fileName: file.name,
        placeholders,
        fileSizeBytes: file.size,
        uploadedAt: now,
        updatedAt: now,
        uploadedBy: session.username,
        templateType,
    };

    console.log(`[word-templates] Uploaded: ${template.name} (${placeholders.length} placeholders), user: ${session.username}`);

    return NextResponse.json({ ok: true, template });
}, ['admin', 'manager']);
