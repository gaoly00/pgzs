/**
 * GET /api/admin/stats — 系统统计概览（admin/manager 可访问）
 *
 * 返回：项目数量、按阶段/类型分布、用户数量、近期活动
 */

import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { getDb } from '@/lib/db/index';

export const GET = withAuth(async (_request, session) => {
    const db = getDb();
    const tenantId = session.tenantId;

    // 项目相关统计
    const projectCount = (db.prepare(
        'SELECT COUNT(*) as count FROM projects WHERE tenant_id = ?'
    ).get(tenantId) as any)?.count || 0;

    const projectsByType = db.prepare(
        'SELECT project_type, COUNT(*) as count FROM projects WHERE tenant_id = ? GROUP BY project_type'
    ).all(tenantId) as { project_type: string; count: number }[];

    // 按阶段统计 — status 是 JSON 字符串
    const allProjects = db.prepare(
        'SELECT status FROM projects WHERE tenant_id = ?'
    ).all(tenantId) as { status: string }[];

    const phaseDistribution: Record<string, number> = {};
    for (const row of allProjects) {
        try {
            const status = JSON.parse(row.status || '{}');
            const phase = status.phase || 'draft';
            phaseDistribution[phase] = (phaseDistribution[phase] || 0) + 1;
        } catch {
            phaseDistribution['draft'] = (phaseDistribution['draft'] || 0) + 1;
        }
    }

    // 用户统计
    const userCount = (db.prepare(
        'SELECT COUNT(*) as count FROM users WHERE tenant_id = ?'
    ).get(tenantId) as any)?.count || 0;

    const usersByRole = db.prepare(
        'SELECT role, COUNT(*) as count FROM users WHERE tenant_id = ? GROUP BY role'
    ).all(tenantId) as { role: string; count: number }[];

    // 近期审计日志统计（最近 7 天）
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const recentActivityCount = (db.prepare(
        'SELECT COUNT(*) as count FROM audit_logs WHERE tenant_id = ? AND timestamp > ?'
    ).get(tenantId, weekAgo) as any)?.count || 0;

    // 最近 5 条操作
    const recentActivities = db.prepare(
        `SELECT timestamp, action, username, detail
         FROM audit_logs WHERE tenant_id = ?
         ORDER BY id DESC LIMIT 5`
    ).all(tenantId) as { timestamp: string; action: string; username: string; detail: string | null }[];

    return NextResponse.json({
        projects: {
            total: projectCount,
            byType: Object.fromEntries(projectsByType.map(r => [r.project_type, r.count])),
            byPhase: phaseDistribution,
        },
        users: {
            total: userCount,
            byRole: Object.fromEntries(usersByRole.map(r => [r.role, r.count])),
        },
        activity: {
            recentWeekCount: recentActivityCount,
            recent: recentActivities.map(a => ({
                timestamp: a.timestamp,
                action: a.action,
                username: a.username,
                detail: a.detail || undefined,
            })),
        },
    });
}, ['admin', 'manager']);
