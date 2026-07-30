'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
    LayoutDashboard, FolderKanban, ClipboardCheck, Shield, Settings,
    Menu as MenuIcon, PanelLeft, PanelLeftClose, ChevronRight,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import * as VisuallyHidden from '@radix-ui/react-visually-hidden';
import { useCurrentUser, type UserRole } from '@/components/auth/require-role';

interface NavItem {
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visibleRoles?: UserRole[];
}

const navItems: NavItem[] = [
    { href: '/projects', label: '工作台', icon: LayoutDashboard },
    { href: '/projects/list', label: '项目管理', icon: FolderKanban },
    { href: '/review-tasks', label: '审核任务', icon: ClipboardCheck, visibleRoles: ['admin', 'manager', 'reviewer'] },
    { href: '/admin', label: '系统管理', icon: Shield, visibleRoles: ['admin', 'manager', 'reviewer'] },
    { href: '/settings', label: '设置', icon: Settings },
];

function SidebarContent({ collapsed, onNavClick }: { collapsed: boolean; onNavClick?: () => void }) {
    const pathname = usePathname();
    const { user } = useCurrentUser();
    const userRole = (user?.role || 'valuer') as UserRole;

    const visibleItems = navItems.filter((item) => {
        if (!item.visibleRoles) return true;
        return item.visibleRoles.includes(userRole);
    });

    const isActive = (href: string) => {
        if (href === '/projects') return pathname === '/projects' || pathname.startsWith('/projects/');
        return pathname.startsWith(href);
    };

    return (
        <div className="flex h-full flex-col dark bg-sidebar">
            {/* Logo */}
            <div className={cn(
                'flex h-14 items-center border-b border-sidebar-border shrink-0',
                collapsed ? 'justify-center px-2' : 'gap-2.5 px-3',
            )}>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sidebar-primary shrink-0">
                    <LayoutDashboard className="h-4 w-4 text-sidebar-primary-foreground" />
                </div>
                {!collapsed && (
                    <div className="min-w-0 flex-1">
                        <h1 className="font-semibold text-sidebar-foreground text-[15px] tracking-tight">评估助手</h1>
                        <p className="text-[11px] text-sidebar-foreground/50 leading-none mt-0.5">SmartVal</p>
                    </div>
                )}
            </div>

            {/* 导航 */}
            <nav className={cn('flex-1 overflow-y-auto py-3', collapsed ? 'px-2' : 'px-2.5')}>
                <div className="space-y-0.5">
                    {visibleItems.map((item) => {
                        const active = isActive(item.href);
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                onClick={onNavClick}
                                className={cn(
                                    'flex items-center gap-3 rounded-lg transition-all duration-150 group',
                                    collapsed ? 'justify-center px-2 py-2.5' : 'px-3 py-2',
                                    active
                                        ? 'bg-sidebar-primary/15 text-sidebar-primary'
                                        : 'text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent',
                                )}
                                title={collapsed ? item.label : undefined}
                            >
                                <item.icon className={cn(
                                    'h-4 w-4 shrink-0 transition-transform duration-200',
                                    active && 'text-sidebar-primary',
                                    !collapsed && 'group-hover:translate-x-0.5',
                                )} />
                                {!collapsed && (
                                    <>
                                        <span className="text-[13px] font-medium flex-1">{item.label}</span>
                                        {active && <ChevronRight className="h-3.5 w-3.5 text-sidebar-primary opacity-0 group-hover:opacity-100 transition-opacity" />}
                                    </>
                                )}
                            </Link>
                        );
                    })}
                </div>
            </nav>

            {/* 底部 */}
            <div className={cn(
                'border-t border-sidebar-border shrink-0',
                collapsed ? 'py-3 text-center' : 'px-4 py-3',
            )}>
                <p className="text-[11px] text-sidebar-foreground/40">
                    {collapsed ? 'v1' : 'SmartVal v0.1'}
                </p>
            </div>
        </div>
    );
}

// 桌面端侧边栏
export function DesktopSidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
    return (
        <aside
            className={cn(
                'hidden md:flex fixed left-0 top-0 z-40 h-screen flex-col dark transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]',
                collapsed ? 'w-14' : 'w-56',
            )}
        >
            <button
                type="button"
                onClick={onToggle}
                title={collapsed ? '展开侧栏' : '折叠侧栏'}
                className="absolute -right-3 top-[18px] z-50 flex h-6 w-6 items-center justify-center rounded-full border border-sidebar-border bg-sidebar shadow-md hover:bg-sidebar-accent transition-colors duration-150"
            >
                {collapsed
                    ? <PanelLeft className="h-3 w-3 text-sidebar-foreground/60" />
                    : <PanelLeftClose className="h-3 w-3 text-sidebar-foreground/60" />
                }
            </button>
            <SidebarContent collapsed={collapsed} />
        </aside>
    );
}

// 移动端侧边栏
export function MobileSidebar({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent side="left" className="w-64 p-0 border-r-0">
                <VisuallyHidden.Root><SheetTitle>导航菜单</SheetTitle></VisuallyHidden.Root>
                <SidebarContent collapsed={false} onNavClick={() => onOpenChange(false)} />
            </SheetContent>
        </Sheet>
    );
}

export function MobileMenuButton({ onClick }: { onClick: () => void }) {
    return (
        <button
            type="button" onClick={onClick}
            className="md:hidden flex items-center justify-center h-8 w-8 rounded-lg hover:bg-muted transition-colors duration-150 mr-2"
        >
            <MenuIcon className="h-5 w-5" />
        </button>
    );
}
