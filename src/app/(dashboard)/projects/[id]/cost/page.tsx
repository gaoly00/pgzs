'use client';

import { use } from 'react';
import { CostApproachTable } from '@/components/cost/CostApproachTable';

export default function CostPage({
    params,
}: {
    params: Promise<{ id: string }>;
}) {
    const { id } = use(params);
    return (
        <div className="flex flex-col h-full w-full max-w-full min-w-0 overflow-hidden">
            <div className="flex-1 min-h-0 w-full min-w-0 overflow-hidden">
                <CostApproachTable projectId={id} />
            </div>
        </div>
    );
}
