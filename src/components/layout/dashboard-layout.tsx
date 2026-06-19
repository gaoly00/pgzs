'use client';

import { useState, useEffect } from 'react';
import { DesktopSidebar, MobileSidebar, MobileMenuButton } from './sidebar';
import { Breadcrumbs } from './breadcrumbs';
import { useHydration } from '@/hooks/use-hydration';
import { Loader2 } from 'lucide-react';
import { getSidebarCollapsed, setSidebarCollapsed } from '@/lib/ui/sidebar-state';

export function DashboardLayout({ children }: { children: React.ReactNode }) {
    const hydrated = useHydration();

    const [collapsed, setCollapsed] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);

    useEffect(() => {
        setCollapsed(getSidebarCollapsed());
    }, []);

    const toggleCollapsed = () => {
        setCollapsed(prev => {
            const next = !prev;
            setSidebarCollapsed(next);
            return next;
        });
    };

    if (!hydrated) {
        return (
            <div className="flex h-screen w-screen items-center justify-center bg-background">
                <div className="flex flex-col items-center gap-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
                        <Loader2 className="h-5 w-5 animate-spin text-primary" />
                    </div>
                    <p className="text-[13px] text-muted-foreground">正在加载 SmartVal...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex h-screen w-full overflow-hidden bg-background">
            {/* 桌面端侧边栏 */}
            <DesktopSidebar collapsed={collapsed} onToggle={toggleCollapsed} />

            {/* 移动端抽屉 */}
            <MobileSidebar open={mobileOpen} onOpenChange={setMobileOpen} />

            {/* 主内容区域 */}
            <div
                className="flex-1 min-w-0 flex flex-col overflow-hidden ml-0 md:ml-[var(--sidebar-width)] transition-[margin-left] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
                style={{ '--sidebar-width': collapsed ? '3.5rem' : '14rem' } as React.CSSProperties}
            >
                {/* 顶部栏 */}
                <header className="flex items-center h-14 shrink-0 border-b border-border/60 bg-card/80 backdrop-blur-sm sticky top-0 z-30 px-5 gap-3">
                    <MobileMenuButton onClick={() => setMobileOpen(true)} />
                    <Breadcrumbs />
                </header>

                {/* 内容区 */}
                <main className="flex-1 min-w-0 overflow-auto">
                    {children}
                </main>
            </div>
        </div>
    );
}
