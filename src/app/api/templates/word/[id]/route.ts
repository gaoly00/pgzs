/**
 * GET  /api/templates/word/[id] — 获取模板 HTML 内容
 * DELETE /api/templates/word/[id] — 删除 Word 模板
 */

import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { readFile, unlink } from 'fs/promises';
import path from 'path';
import { getDb } from '@/lib/db/index';

const WORD_DIR = path.join(process.cwd(), 'data', 'templates', 'word');

/** GET — 读取模板 HTML（用于占位符替换） */
export const GET = withAuth(async (
    _request: NextRequest,
    _session,
    { params }: { params: Promise<{ id: string }> },
) => {
    const { id: templateId } = await params;
    try {
        const html = await readFile(path.join(WORD_DIR, `${templateId}.html`), 'utf-8');
        return new NextResponse(html, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
    } catch {
        return NextResponse.json({ error: '模板 HTML 不存在' }, { status: 404 });
    }
});

/** DELETE — 删除 Word 模板 */
export const DELETE = withAuth(async (
    _request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> },
) => {
    const { id: templateId } = await params;
    const db = getDb();

    const row = db.prepare('SELECT name, original_name FROM word_templates WHERE id = ?').get(templateId) as any;
    if (!row) {
        return NextResponse.json({ error: '模板不存在' }, { status: 404 });
    }

    // 删除文件
    try { await unlink(path.join(WORD_DIR, `${templateId}.docx`)); } catch { /* ignore */ }
    try { await unlink(path.join(WORD_DIR, `${templateId}.html`)); } catch { /* ignore */ }

    // 删除数据库记录
    db.prepare('DELETE FROM word_templates WHERE id = ?').run(templateId);

    console.log(`[word-templates] 删除: ${row.name}, 操作者: ${session.username}`);
    return NextResponse.json({ ok: true, message: `模板「${row.name}」已删除` });
}, ['admin', 'manager']);
