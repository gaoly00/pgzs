import { NextRequest, NextResponse } from 'next/server';
import { stat } from 'fs/promises';
import path from 'path';
import { withAuth } from '@/lib/auth/with-auth';
import { getProject } from '@/lib/repositories/project-repo';
import { getSheetData } from '@/lib/repositories/sheet-repo';

const PROJECTS_DIR = path.join(process.cwd(), 'data', 'projects');
const PROJECT_WORKBOOK_FILENAME = 'sales_comp.xlsx';

/**
 * GET /api/projects/[id]/sales-comp/status
 * 查询项目的比较法工作簿状态（租户隔离）
 * 同时检查磁盘 .xlsx 文件和 SQLite sheets 表
 */
export const GET = withAuth(async (
    _request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> }
) => {
    const { id: projectId } = await params;

    if (!projectId) {
        return NextResponse.json({ error: '缺少项目 ID' }, { status: 400 });
    }

    // 租户隔离：验证项目归属
    const project = getProject(session.tenantId, projectId, session.userId);
    if (!project) {
        return NextResponse.json({ error: '项目不存在' }, { status: 404 });
    }

    // 1. 检查 SQLite sheets 表
    const sheetData = getSheetData(session.tenantId, projectId, 'sales-comp');
    if (sheetData) {
        return NextResponse.json({
            exists: true,
            source: 'sqlite',
        });
    }

    // 2. 回退：检查磁盘 .xlsx 文件（兼容旧数据）
    try {
        const workbookPath = path.join(PROJECTS_DIR, session.tenantId, projectId, PROJECT_WORKBOOK_FILENAME);
        const fileStat = await stat(workbookPath);

        return NextResponse.json({
            exists: true,
            source: 'file',
            size: fileStat.size,
            updatedAt: fileStat.mtime.toISOString(),
        });
    } catch {
        return NextResponse.json({
            exists: false,
            size: 0,
            updatedAt: null,
        });
    }
});
