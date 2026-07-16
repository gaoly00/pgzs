import { NextResponse } from 'next/server';
import { stat, unlink } from 'fs/promises';
import path from 'path';
import { withAuth } from '@/lib/auth/with-auth';

// 母板模板存储路径
const TEMPLATES_DIR = path.join(process.cwd(), 'data', 'templates');
const TEMPLATE_FILENAME = 'sales_comp_template.xlsx';

/**
 * GET /api/templates/sales-comp/status
 * 查询比较法母板模板是否已上传
 */
export const GET = withAuth(async () => {
    try {
        const filePath = path.join(TEMPLATES_DIR, TEMPLATE_FILENAME);
        const fileStat = await stat(filePath);

        return NextResponse.json({
            exists: true,
            size: fileStat.size,
            updatedAt: fileStat.mtime.toISOString(),
        });
    } catch {
        // 文件不存在
        return NextResponse.json({
            exists: false,
            size: 0,
            updatedAt: null,
        });
    }
});

/**
 * DELETE /api/templates/sales-comp/status
 * 删除比较法母板模板
 * 需要 admin 或 manager 角色
 */
export const DELETE = withAuth(async () => {
    const filePath = path.join(TEMPLATES_DIR, TEMPLATE_FILENAME);
    try {
        await unlink(filePath);
        return NextResponse.json({ ok: true, message: 'Excel 模板已删除' });
    } catch {
        return NextResponse.json({ ok: true, message: 'Excel 模板不存在或已删除' });
    }
}, ['admin', 'manager']);
