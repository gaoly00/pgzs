'use client';

import { use } from 'react';
import { MarketApproachConsole } from '@/components/sales-comp/MarketApproachConsole';

/**
 * 比较法页面 — 比较法总控台（定性评级推导定量结果）
 */
export default function SalesCompPage({
    params,
}: {
    params: Promise<{ id: string }>;
}) {
    const { id } = use(params);
    return (
        <div className="flex flex-col h-full w-full max-w-full min-w-0 overflow-hidden">
            <div className="flex-1 min-h-0 w-full min-w-0 overflow-hidden">
                <MarketApproachConsole projectId={id} />
            </div>
        </div>
    );
}
