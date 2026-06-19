'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { ChevronRight, Home } from 'lucide-react';
import { useSmartValStore } from '@/store';
import { METHOD_NAME_MAP } from '@/types';

export function Breadcrumbs() {
    const pathname = usePathname();
    const projects = useSmartValStore((s) => s.projects);

    const segments = pathname.split('/').filter(Boolean);
    const crumbs: { label: string; href: string }[] = [];

    let accumulatedPath = '';
    for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        accumulatedPath += `/${seg}`;

        if (METHOD_NAME_MAP[seg]) {
            crumbs.push({ label: METHOD_NAME_MAP[seg], href: accumulatedPath });
            continue;
        }

        const project = projects.find((p) => p.id === seg);
        const fallbackLabel = seg.charAt(0).toUpperCase() + seg.slice(1);
        crumbs.push({ label: project ? project.name : fallbackLabel, href: accumulatedPath });
    }

    if (crumbs.length === 0) return null;

    return (
        <nav className="flex items-center gap-1 text-[13px]" aria-label="面包屑导航">
            <Link
                href="/projects"
                className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors duration-150 rounded-md px-1.5 py-0.5 hover:bg-muted"
            >
                <Home className="h-3.5 w-3.5" />
            </Link>
            {crumbs.map((crumb, i) => {
                const isLast = i === crumbs.length - 1;
                return (
                    <span key={crumb.href} className="flex items-center gap-1">
                        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50" />
                        {isLast ? (
                            <span className="font-medium text-foreground px-1.5 py-0.5">{crumb.label}</span>
                        ) : (
                            <Link
                                href={crumb.href}
                                className="text-muted-foreground hover:text-foreground transition-colors duration-150 rounded-md px-1.5 py-0.5 hover:bg-muted"
                            >
                                {crumb.label}
                            </Link>
                        )}
                    </span>
                );
            })}
        </nav>
    );
}
