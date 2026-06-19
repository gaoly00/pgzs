'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const TABS = [
    { key: 'sales_comp', label: 'Sales Comparison', path: 'sales-comp' },
    { key: 'income', label: 'Income Approach', path: 'income' },
    { key: 'cost', label: 'Cost Approach', path: 'cost' },
    { key: 'dev', label: 'Hypothetical Dev', path: 'dev' },
];

export default function ValuationMethodTabs({ projectId }: { projectId: string }) {
    const pathname = usePathname();

    return (
        <div className="flex items-center gap-0.5 bg-muted/60 p-1 rounded-xl shrink-0">
            {TABS.map((tab) => {
                const href = `/projects/${projectId}/${tab.path}`;
                const isActive = pathname.includes(`/${tab.path}`);

                return (
                    <Link
                        key={tab.key}
                        href={href}
                        className={cn(
                            "px-4 py-2 text-[13px] font-medium rounded-lg transition-all duration-150",
                            isActive
                                ? "bg-card text-primary shadow-sm"
                                : "text-muted-foreground hover:text-foreground hover:bg-muted"
                        )}
                    >
                        {tab.label}
                    </Link>
                );
            })}
        </div>
    );
}
