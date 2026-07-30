'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';

/* ============================================================
   WorkspacePanel — unified shell for project sub-pages under
   projects/[id]/*. Replaces the old `-m-4` hack.
   Each sub-page (basic-info, cost, income, sales-comp, etc.)
   should wrap its content in <WorkspacePanel>.
   ============================================================ */

type WorkspacePanelProps = {
    title: string;
    subtitle?: string;
    icon?: LucideIcon;
    /** Right-aligned actions (save, export, etc.) */
    actions?: React.ReactNode;
    /** Toolbar row: tabs, filters, segment controls */
    toolbar?: React.ReactNode;
    children: React.ReactNode;
    /** padding variant. "default" for forms, "flush" for full-bleed tables */
    padding?: 'default' | 'flush';
    className?: string;
};

export function WorkspacePanel({
    title,
    subtitle,
    icon: Icon,
    actions,
    toolbar,
    children,
    padding = 'default',
    className,
}: WorkspacePanelProps) {
    return (
        <div className="h-full overflow-auto bg-background">
            <div className="mx-auto w-full max-w-[1400px] px-6 py-6 md:px-8 md:py-7">
                {/* Header */}
                <header className="flex items-start justify-between gap-4 mb-5">
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2.5">
                            {Icon && (
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                                    <Icon className="h-4 w-4" />
                                </div>
                            )}
                            <h2 className="text-lg font-semibold text-foreground tracking-tight" style={{ lineHeight: 1.3 }}>
                                {title}
                            </h2>
                        </div>
                        {subtitle && <p className="text-[13px] text-muted-foreground mt-1">{subtitle}</p>}
                    </div>
                    {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
                </header>

                {/* Toolbar */}
                {toolbar && <div className="flex flex-wrap items-center gap-2 mb-4">{toolbar}</div>}

                {/* Content */}
                <div className={cn(padding === 'default' ? 'space-y-4' : '', className)}>
                    {children}
                </div>
            </div>
        </div>
    );
}
