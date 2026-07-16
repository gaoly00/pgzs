/**
 * 项目 API
 * GET  /api/projects — 获取当前租户的项目列表
 * POST /api/projects — 创建新项目
 */

import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { v4 as uuidv4 } from 'uuid';
import {
    listProjects,
    createProject,
    type ServerProject,
} from '@/lib/repositories/project-repo';
import { writeAuditLog, AuditAction } from '@/lib/audit-logger';

/** GET — 获取项目列表（支持分页 ?page=1&pageSize=20） */
export const GET = withAuth(async (request, session) => {
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1', 10);
    const pageSize = parseInt(searchParams.get('pageSize') || '0', 10);

    // pageSize=0 表示不分页，返回全量（兼容工作台大盘）
    if (pageSize <= 0) {
        const all = listProjects(session.tenantId, session.userId);
        return NextResponse.json({ projects: all.projects, total: all.total });
    }

    const result = listProjects(session.tenantId, session.userId, page, pageSize);
    return NextResponse.json({
        projects: result.projects,
        total: result.total,
        page,
        pageSize,
        totalPages: Math.ceil(result.total / pageSize),
    });
});

/** POST — 创建新项目 */
export const POST = withAuth(async (request: NextRequest, session) => {
    const body = await request.json();
    const { name, projectNumber, projectType, valuationDate, propertyType, gfa, address, valuationMethods } = body;

    if (!name || typeof name !== 'string' || !name.trim()) {
        return NextResponse.json({ error: '项目名称不能为空' }, { status: 400 });
    }

    const now = new Date().toISOString();
    const project: ServerProject = {
        id: uuidv4(),
        tenantId: session.tenantId,
        userId: session.userId,
        name: name.trim(),
        projectNumber: projectNumber || '',
        projectType: projectType || 'market-value',
        valuationDate: valuationDate || new Date().toISOString().split('T')[0],
        propertyType: propertyType || '',
        gfa: gfa ?? null,
        address: address || '',
        valuationMethods: valuationMethods || ['sales-comp'],
        salesAnchors: {},
        salesResult: { unitPrice: null, totalValue: null },
        valuationConclusion: {
            methodWeights: {},
            finalUnitPrice: null,
            finalTotalPrice: null,
            finalTotalPriceWan: null,
            buildingArea: null,
            activeMethods: [],
        },
        extractedMetrics: {},
        customFields: [],
        status: {
            isDirty: false,
            reportGeneratedAt: null,
        },
        basicInfo: {},
        createdBy: session.userId,
        createdAt: now,
        updatedAt: now,
    };

    createProject(session.tenantId, session.userId, project);

    // 审计日志
    writeAuditLog({
        action: AuditAction.PROJECT_CREATE,
        userId: session.userId,
        username: session.username,
        tenantId: session.tenantId,
        targetId: project.id,
        targetType: 'project',
        details: `创建项目: ${project.name}`,
    });

    return NextResponse.json({ ok: true, project }, { status: 201 });
});
