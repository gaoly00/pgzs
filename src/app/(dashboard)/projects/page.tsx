"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import {
  ArrowUpRight,
  ArrowDownRight,
  ClipboardList,
  FileCheck2,
  Wallet,
  AlertTriangle,
  Plus,
  LayoutDashboard,
  MoreHorizontal,
  ExternalLink,
  Pencil,
  Trash2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Badge } from "@/components/ui/badge"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { apiGet } from "@/lib/api-client"
import { PROJECT_PHASES, type Project, type ProjectPhase } from "@/types"

// ── 阶段 → Badge 映射 ──
const PHASE_LABEL: Record<string, string> = {
  draft: "草稿",
  "data-entry": "数据录入",
  "pending-review": "待审核",
  completed: "已完成",
  archived: "已归档",
}

const PHASE_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  draft: "secondary",
  "data-entry": "default",
  "pending-review": "destructive",
  completed: "outline",
  archived: "secondary",
}

// ── 阶段 → 进度百分比 ──
function phaseProgress(phase: string): number {
  const map: Record<string, number> = {
    draft: 10,
    "data-entry": 35,
    "pending-review": 75,
    completed: 100,
    archived: 100,
  }
  return map[phase] ?? 10
}

// ── 格式化日期 ──
function fmtDate(iso: string): string {
  if (!iso) return "—"
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}

// ── 统计卡片 ──
function MetricCards({ projects }: { projects: Project[] }) {
  const activeCount = projects.filter(
    (p) => p.status?.phase && !["completed", "archived"].includes(p.status.phase)
  ).length
  const reviewCount = projects.filter((p) => p.status?.phase === "pending-review").length

  // 汇总评估总值
  const totalValue = projects.reduce((sum, p) => {
    const v = p.salesResult?.totalValue ?? 0
    return sum + v
  }, 0)
  const totalValueYi = totalValue > 0 ? (totalValue / 100_000_000).toFixed(2) : "0"

  const stats = [
    {
      label: "进行中项目",
      value: String(activeCount),
      delta: `共 ${projects.length} 个`,
      up: true,
      icon: ClipboardList,
      hint: "全部项目",
      tone: "primary" as const,
    },
    {
      label: "本月已出具报告",
      value: "—",
      delta: "即将接入",
      up: true,
      icon: FileCheck2,
      hint: "报表模块开发中",
      tone: "success" as const,
    },
    {
      label: "评估总值",
      value: totalValueYi,
      unit: "亿元",
      delta: projects.length > 0 ? "实时" : "—",
      up: true,
      icon: Wallet,
      hint: "全部项目汇总",
      tone: "primary" as const,
    },
    {
      label: "待复核任务",
      value: String(reviewCount),
      delta: reviewCount > 0 ? "需关注" : "暂无",
      up: false,
      icon: AlertTriangle,
      hint: "今日截止",
      tone: "warning" as const,
    },
  ]

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {stats.map((s) => (
        <Card key={s.label} className="relative overflow-hidden bg-white shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span
                className={cn(
                  "flex h-10 w-10 items-center justify-center rounded-lg",
                  s.tone === "warning"
                    ? "bg-warning/10 text-warning"
                    : "bg-primary/10 text-primary",
                )}
              >
                <s.icon className="h-5 w-5" />
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium",
                  s.tone === "warning"
                    ? "bg-warning/15 text-warning"
                    : s.up
                      ? "bg-chart-3/15 text-chart-3"
                      : "bg-destructive/15 text-destructive",
                )}
              >
                {s.up ? (
                  <ArrowUpRight className="h-3 w-3" />
                ) : (
                  <ArrowDownRight className="h-3 w-3" />
                )}
                {s.delta}
              </span>
            </div>
            <div className="mt-4 flex items-baseline gap-1">
              <span className="text-2xl font-semibold tracking-tight tabular-nums">
                {s.value}
              </span>
              {s.unit && (
                <span className="text-sm text-muted-foreground">{s.unit}</span>
              )}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
              <span>{s.label}</span>
              <span className="text-xs">· {s.hint}</span>
            </div>
          </CardContent>
          <div
            className={cn(
              "absolute left-0 top-0 bottom-0 w-1",
              s.tone === "warning" ? "bg-warning" : "bg-primary",
            )}
          />
        </Card>
      ))}
    </div>
  )
}

// ── 最近项目表格（真实数据） ──
function RecentProjectsTable({ projects }: { projects: Project[] }) {
  const recent = projects.slice(0, 5)

  return (
    <Card className="bg-white shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <div>
          <CardTitle className="text-base font-semibold">最近评估项目</CardTitle>
          <p className="text-sm text-muted-foreground mt-0.5">
            {projects.length > 0
              ? `共 ${projects.length} 个项目，显示最近 ${recent.length} 个`
              : "暂无项目"}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button size="sm" asChild>
            <Link href="/projects/new">
              <Plus className="mr-1.5 h-4 w-4" />
              新建项目
            </Link>
          </Button>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/projects/list">查看全部</Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {recent.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <ClipboardList className="h-8 w-8 text-muted-foreground/40 mb-3" />
            <p className="text-sm text-muted-foreground">暂无评估项目</p>
            <Button className="mt-4" size="sm" asChild>
              <Link href="/projects/new">
                <Plus className="mr-1.5 h-4 w-4" />
                新建项目
              </Link>
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-sm">
              <thead>
                <tr className="border-y border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="px-5 py-3 font-medium">项目名称</th>
                  <th className="px-5 py-3 font-medium">估价目的</th>
                  <th className="px-5 py-3 font-medium">当前阶段</th>
                  <th className="px-5 py-3 font-medium">进度</th>
                  <th className="px-5 py-3 font-medium">更新时间</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody>
                {recent.map((p) => {
                  const phase = p.status?.phase || "draft"
                  const progress = phaseProgress(phase)
                  return (
                    <tr
                      key={p.id}
                      className="border-b border-border/60 last:border-0 transition-colors hover:bg-accent/40"
                    >
                      <td className="px-5 py-3.5">
                        <Link
                          href={`/projects/${p.id}`}
                          className="font-medium text-foreground hover:text-primary transition-colors"
                        >
                          {p.name}
                        </Link>
                        <div className="font-mono text-xs text-muted-foreground mt-0.5">
                          {p.projectNumber || p.id.slice(0, 8)}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-muted-foreground">
                        {p.basicInfo?.valuationPurpose || "—"}
                      </td>
                      <td className="px-5 py-3.5">
                        <Badge variant={PHASE_VARIANT[phase] ?? "secondary"}>
                          {PHASE_LABEL[phase] ?? phase}
                        </Badge>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <Progress value={progress} className="h-1.5 w-20" />
                          <span className="w-9 text-xs tabular-nums text-muted-foreground">
                            {progress}%
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-muted-foreground text-xs">
                        {fmtDate(p.updatedAt)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem asChild>
                              <Link href={`/projects/${p.id}`}>
                                <ExternalLink className="mr-2 h-4 w-4" />
                                进入项目
                              </Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-destructive"
                              onClick={() => {
                                if (confirm(`确定要删除项目「${p.name}」吗？此操作无法撤销。`)) {
                                  // TODO: 调用删除 API
                                }
                              }}
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              删除项目
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ── 主页面 ──
export default function DashboardPage() {
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      const res = await apiGet<{ projects: Project[] }>("/api/projects")
      if (res.ok) {
        // 按更新时间降序排列
        const sorted = [...res.data.projects].sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        )
        setProjects(sorted)
      }
      setLoading(false)
    }
    load()
  }, [])

  return (
    <div className="page-shell">
      <div className="page-shell__inner mx-auto w-full max-w-[1400px] px-6 py-6 md:px-8 md:py-7">
        <header className="page-shell__header">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                <LayoutDashboard className="h-4 w-4" />
              </div>
              <h1 className="page-shell__title">工作台概览</h1>
            </div>
            <p className="page-shell__subtitle">
              欢迎回来，开始今天的估价工作
            </p>
          </div>
        </header>

        {loading ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-32 rounded-xl bg-muted animate-pulse" />
              ))}
            </div>
            <div className="h-96 rounded-xl bg-muted animate-pulse" />
          </div>
        ) : (
          <>
            <section className="mb-6">
              <MetricCards projects={projects} />
            </section>

            <section className="flex flex-col gap-6">
              <RecentProjectsTable projects={projects} />
            </section>
          </>
        )}
      </div>
    </div>
  )
}
