'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';

/* ============================================================
   PageShell — mandatory wrapper for every dashboard page.
   All pages in app/(dashboard) must wrap their content in <PageShell>.
   See UI_GUIDELINES.md for the full spec.
   ============================================================ */

type PageShellProps = {
    title: string;
    subtitle?: React.ReactNode;
    /** Optional icon shown to the left of the title */
    icon?: LucideIcon;
    /** Right-aligned primary actions (e.g. "New project" button) */
    actions?: React.ReactNode;
    /** Toolbar row: search, filters, segment controls */
    toolbar?: React.ReactNode;
    /** Main content: cards, tables, forms */
    children: React.ReactNode;
    /** Max width of the inner container. Default 1400px. */
    maxWidth?: 'default' | 'narrow' | 'wide';
    className?: string;
};

const maxWidthMap = {
    narrow: 'max-w-[960px]',
    default: 'max-w-[1400px]',
    wide: 'max-w-[1600px]',
} as const;

export function PageShell({
    title,
    subtitle,
    icon: Icon,
    actions,
    toolbar,
    children,
    maxWidth = 'default',
    className,
}: PageShellProps) {
    return (
        <div className="page-shell">
            <div className={cn('page-shell__inner mx-auto w-full', maxWidthMap[maxWidth], className)}>
                {/* Header row */}
                <header className="page-shell__header">
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2.5">
                            {Icon && (
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                                    <Icon className="h-4 w-4" />
                                </div>
                            )}
                            <h1 className="page-shell__title">{title}</h1>
                        </div>
                        {subtitle && <p className="page-shell__subtitle">{subtitle}</p>}
                    </div>
                    {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
                </header>

                {/* Toolbar row */}
                {toolbar && <div className="page-shell__toolbar">{toolbar}</div>}

                {/* Content */}
                <div className="page-shell__content">{children}</div>
            </div>
        </div>
    );
}

/* ============================================================
   PageHeader / PageContent — escape hatch for pages that need
   a custom layout but still want consistent spacing.
   Prefer <PageShell> in 95% of cases.
   ============================================================ */

export function PageHeader({
    title,
    subtitle,
    icon: Icon,
    actions,
}: Omit<PageShellProps, 'children' | 'toolbar'>) {
    return (
        <header className="page-shell__header">
            <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5">
                    {Icon && (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                            <Icon className="h-4 w-4" />
                        </div>
                    )}
                    <h1 className="page-shell__title">{title}</h1>
                </div>
                {subtitle && <p className="page-shell__subtitle">{subtitle}</p>}
            </div>
            {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
    );
}

export function PageContent({ children, className }: { children: React.ReactNode; className?: string }) {
    return <div className={cn('page-shell__content', className)}>{children}</div>;
}

/* ============================================================
   StatCard — white card with left semantic color bar.
   tone drives the 3px left bar color.
   ============================================================ */

type Tone = 'primary' | 'success' | 'warning' | 'info' | 'error';

type StatCardProps = {
    label: string;
    value: React.ReactNode;
    unit?: string;
    tone?: Tone;
    trend?: React.ReactNode;
    icon?: LucideIcon;
    className?: string;
};

export function StatCard({ label, value, unit, tone = 'primary', trend, icon: Icon, className }: StatCardProps) {
    return (
        <div className={cn('stat-card', className)} data-tone={tone}>
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <p className="stat-card__label">{label}</p>
                    <div className="flex items-baseline">
                        <span className="stat-card__value">{value}</span>
                        {unit && <span className="stat-card__unit">{unit}</span>}
                    </div>
                    {trend && <div className="stat-card__trend">{trend}</div>}
                </div>
                {Icon && (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        <Icon className="h-4 w-4" />
                    </div>
                )}
            </div>
        </div>
    );
}

/* ============================================================
   StatusBadge — semantic soft background + foreground text.
   ============================================================ */

type StatusBadgeProps = {
    children: React.ReactNode;
    tone?: Tone | 'neutral';
    className?: string;
};

export function StatusBadge({ children, tone = 'neutral', className }: StatusBadgeProps) {
    return (
        <span className={cn('status-badge', className)} data-tone={tone}>
            {children}
        </span>
    );
}

/* ============================================================
   EmptyState — illustration + title + desc + optional CTA.
   ============================================================ */

type EmptyStateProps = {
    icon?: LucideIcon;
    title: string;
    description?: string;
    action?: React.ReactNode;
    className?: string;
};

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
    return (
        <div className={cn('empty-state', className)}>
            <div className="empty-state__icon">
                {Icon ? <Icon className="h-5 w-5" /> : null}
            </div>
            <p className="empty-state__title">{title}</p>
            {description && <p className="empty-state__desc">{description}</p>}
            {action && <div className="empty-state__action">{action}</div>}
        </div>
    );
}

/* ============================================================
   LoadingSkeleton — pulse placeholder rows.
   ============================================================ */

type LoadingSkeletonProps = {
    rows?: number;
    className?: string;
};

export function LoadingSkeleton({ rows = 3, className }: LoadingSkeletonProps) {
    return (
        <div className={cn('space-y-3', className)}>
            {Array.from({ length: rows }).map((_, i) => (
                <div key={i} className="skeleton h-12 w-full" />
            ))}
        </div>
    );
}

/* ============================================================
   NumberDisplay — formatted numeric value with tabular figures.
   For valuation tables: amounts, areas, unit prices.
   ============================================================ */

type NumberDisplayProps = {
    value: number | null | undefined;
    /** decimal places, default 2 */
    decimals?: number;
    /** prefix string (e.g. "¥") */
    prefix?: string;
    /** suffix string (e.g. "万元", "㎡") */
    suffix?: string;
    /** show thousands separators, default true */
    groupSeparator?: boolean;
    /** placeholder when value is null/undefined */
    placeholder?: string;
    className?: string;
};

export function NumberDisplay({
    value,
    decimals = 2,
    prefix = '',
    suffix = '',
    groupSeparator = true,
    placeholder = '—',
    className,
}: NumberDisplayProps) {
    if (value === null || value === undefined || Number.isNaN(value)) {
        return <span className={cn('text-muted-foreground', className)}>{placeholder}</span>;
    }
    const formatted = new Intl.NumberFormat('zh-CN', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping: groupSeparator,
    }).format(value);
    return (
        <span className={cn('font-mono tabular-nums', className)}>
            {prefix}{formatted}{suffix}
        </span>
    );
}
