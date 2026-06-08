'use client';

import { use } from 'react';
import IncomeApproachTable from '@/components/income/IncomeApproachTable';

export default function IncomePage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    return <IncomeApproachTable projectId={id} />;
}
