"use client"

import { useEffect, useState, use } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import {
  ArrowLeft,
  Building2,
  Loader2,
  Home,
  ChevronRight,
  Settings,
  LogOut,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { apiGet, apiPost } from "@/lib/api-client"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useSmartValStore } from "@/store"
import { toast } from "sonner"
import { useCurrentUser } from "@/components/auth/require-role"
import type { Project, ValuationMethodKey } from "@/types"

type ProjectNavTab = {
  label: string
  methodKey: ValuationMethodKey | null
  href: (id: string) => string
}

const TABS: ProjectNavTab[] = [
  { label: "基本信息", methodKey: null, href: (id: string) => `/projects/${id}/basic-info` },
  { label: "比较法", methodKey: "sales-comp", href: (id: string) => `/projects/${id}/sales-comp` },
  { label: "成本法", methodKey: "cost-approach", href: (id: string) => `/projects/${id}/cost` },
  { label: "收益法", methodKey: "income-approach", href: (id: string) => `/projects/${id}/income` },
  { label: "假设开发法", methodKey: "hypothetical-dev", href: (id: string) => `/projects/${id}/hypothetical-dev` },
  { label: "测算结果", methodKey: null, href: (id: string) => `/projects/${id}/conclusion` },
  { label: "估价报告", methodKey: null, href: (id: string) => `/projects/${id}/report` },
]

export default function ProjectLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ id: string }>
}) {
  const { id } = use(params)
  const pathname = usePathname()
  const { user } = useCurrentUser()
  const userInitial = user?.username?.charAt(0).toUpperCase() || 'U'
  const router = useRouter()

  async function handleLogout() {
    const result = await apiPost('/api/auth/logout')
    if (result.ok) {
      toast.success('已安全退出')
      router.push('/login')
      router.refresh()
    }
  }
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // 从 store 读取（可能已被工作台填充）
  const stored = useSmartValStore((s) => s.projects.find((p) => p.id === id))

  useEffect(() => {
    // 如果 store 已有，直接使用
    if (stored) {
      setLoading(false)
      return
    }
    // 否则从 API 拉取并注入 store
    async function load() {
      const res = await apiGet<{ project: Project }>(`/api/projects/${id}`)
      if (res.ok) {
        // 注入 store 供子页面（basic-info 等）使用
        useSmartValStore.setState((s) => ({
          projects: [...s.projects.filter((p) => p.id !== res.data.project.id), res.data.project],
        }))
      } else {
        setError("项目不存在或已被删除")
      }
      setLoading(false)
    }
    load()
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  const project = stored

  // 加载态
  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          <p className="text-sm text-muted-foreground">加载项目数据…</p>
        </div>
      </div>
    )
  }

  // 错误态
  if (error || !project) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="flex flex-col items-center gap-4 text-center max-w-sm">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
            <Building2 className="h-7 w-7 text-muted-foreground/40" />
          </div>
          <h3 className="text-lg font-semibold">{error || "项目未找到"}</h3>
          <p className="text-sm text-muted-foreground">该项目可能已被删除或你没有访问权限</p>
          <Button asChild>
            <Link href="/projects/list">
              <ArrowLeft className="mr-2 h-4 w-4" />
              返回项目列表
            </Link>
          </Button>
        </div>
      </div>
    )
  }

  const selectedMethods = project.valuationMethods ?? []
  const visibleTabs = TABS.filter(
    (tab) => tab.methodKey === null || selectedMethods.includes(tab.methodKey)
  )

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* 顶部导航：面包屑 + Tab（同一行） */}
      <header className="shrink-0 border-b border-border bg-card">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
          {/* 面包屑 */}
          <nav aria-label="面包屑" className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
            <Home className="size-4 shrink-0" />
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/50" />
            <Link href="/projects/list" className="shrink-0 hover:text-foreground transition-colors">
              项目管理
            </Link>
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/50" />
            <span className="max-w-[160px] truncate font-medium text-foreground">
              {project.name}
            </span>
          </nav>

          {/* 分隔线 */}
          <span className="hidden h-5 w-px shrink-0 bg-border md:block" aria-hidden="true" />

          {/* Tabs */}
          <nav className="flex items-center gap-1" role="tablist">
            {visibleTabs.map((tab) => {
              const href = tab.href(id)
              const active = pathname === href || pathname.startsWith(href + "/")
              return (
                <Link
                  key={tab.label}
                  href={href}
                  role="tab"
                  aria-selected={active}
                  className={`relative rounded-md px-3 py-1.5 text-sm transition-colors ${
                    active
                      ? "font-medium text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span className="absolute inset-x-2 -bottom-3 h-0.5 rounded-full bg-primary" />
                  )}
                </Link>
              )
            })}
          </nav>

          <div className="flex-1" />

          {/* 用户下拉菜单 */}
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
        </div>
      </header>

      {/* 子页面内容 */}
      <div className="flex-1 overflow-auto">{children}</div>
    </div>
  )
}
