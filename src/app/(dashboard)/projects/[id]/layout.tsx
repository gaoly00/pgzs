'use client';

import { use } from 'react';

export default function ProjectLayout({
    children,
    params,
}: {
    children: React.ReactNode;
    params: Promise<{ id: string }>;
}) {
    const { id } = use(params);

    return (
        <div className="h-full -m-4">
            {children}
        </div>
    );
}
