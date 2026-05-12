'use client';

import { use } from 'react';
import { ConclusionDashboard } from '@/components/conclusion/ConclusionDashboard';

/**
 * 估价结论页面 — 独立的结论仪表盘
 *
 * 自动汇总各方法的 extractedMetrics 结果，
 * 支持选择最终采纳方案和手动输入估价。
 */
export default function ConclusionPage({
    params,
}: {
    params: Promise<{ id: string }>;
}) {
    const { id } = use(params);
    return (
        <div className="flex flex-col h-full w-full max-w-full min-w-0 overflow-hidden">
            <div className="flex-1 min-h-0 w-full min-w-0 overflow-hidden">
                <ConclusionDashboard projectId={id} />
            </div>
        </div>
    );
}
