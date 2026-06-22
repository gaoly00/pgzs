'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { DesktopSidebar, MobileSidebar, MobileMenuButton } from './sidebar';
import { Breadcrumbs } from './breadcrumbs';
import { useHydration } from '@/hooks/use-hydration';
import { Loader2, User, Settings, LogOut } from 'lucide-react';
import { getSidebarCollapsed, setSidebarCollapsed } from '@/lib/ui/sidebar-state';
import { useCurrentUser } from '@/components/auth/require-role';
import { apiPost } from '@/lib/api-client';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';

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

    const { user } = useCurrentUser();
    const userInitial = user?.username?.charAt(0).toUpperCase() || 'U';
    const router = useRouter();
    const pathname = usePathname();
    const isProjectDetail = pathname.startsWith('/projects/') && !pathname.startsWith('/projects/list') && pathname !== '/projects';

    async function handleLogout() {
        const result = await apiPost('/api/auth/logout');
        if (result.ok) {
            toast.success('已安全退出');
            router.push('/login');
            router.refresh();
        }
    }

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
        <div className="flex h-screen w-full overflow-hidden bg-slate-50">
            {/* 桌面端侧边栏 */}
            <DesktopSidebar collapsed={collapsed} onToggle={toggleCollapsed} />

            {/* 移动端抽屉 */}
            <MobileSidebar open={mobileOpen} onOpenChange={setMobileOpen} />

            {/* 主内容区域 */}
            <div
                className="flex-1 min-w-0 flex flex-col overflow-hidden ml-0 md:ml-[var(--sidebar-width)] transition-[margin-left] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
                style={{ '--sidebar-width': collapsed ? '3.5rem' : '14rem' } as React.CSSProperties}
            >
                {/* 顶部栏 — 项目详情页整体隐藏，V0 导航接管 */}
                <header className={`flex items-center h-14 shrink-0 border-b border-slate-200 bg-white sticky top-0 z-30 px-5 gap-3 ${isProjectDetail ? 'hidden' : ''}`}>
                    <MobileMenuButton onClick={() => setMobileOpen(true)} />
                    <Breadcrumbs />
                    {/* 右侧用户头像 — 下拉菜单 */}
                    <div className="flex-1" />
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button className="flex items-center gap-2 shrink-0 rounded-full bg-muted/60 px-3 py-1.5 hover:bg-muted transition-colors">
                                <span className="text-[12px] font-medium text-muted-foreground">
                                    {user?.username || '用户'}
                                </span>
                                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-primary">
                                    <span className="text-[12px] font-semibold">{userInitial}</span>
                                </div>
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                            <div className="px-3 py-2.5">
                                <p className="text-sm font-medium">{user?.username || '用户'}</p>
                                <p className="text-xs text-muted-foreground mt-0.5">{user?.role || '估价师'}</p>
                            </div>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem asChild>
                                <Link href="/settings">
                                    <Settings className="mr-2 h-4 w-4" />
                                    系统设置
                                </Link>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive" onClick={handleLogout}>
                                <LogOut className="mr-2 h-4 w-4" />
                                退出登录
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </header>

                {/* 内容区 */}
                <main className="flex-1 min-w-0 overflow-auto">
                    {children}
                </main>
            </div>
        </div>
    );
}
