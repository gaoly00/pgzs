"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import {
  Plus,
  Search,
  MoreHorizontal,
  Building2,
  Pencil,
  Trash2,
  ExternalLink,
  X,
  FolderOpen,
  ChevronLeft,
  ChevronRight,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { Card, CardContent } from "@/components/ui/card"
import { apiGet } from "@/lib/api-client"
import type { Project } from "@/types"

// ── 阶段映射 ──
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

function fmtDate(iso: string): string {
  if (!iso) return "—"
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}

// ── 估价目的标准枚举（数据字典，不随数据变化） ──
const PURPOSE_DICT = [
  "市场价值",
  "课税",
  "租金",
  "抵押",
  "司法",
]

const PAGE_SIZE = 15

export default function ProjectListPage() {
  const [projects, setProjects] = useState<Project[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")
  const [phaseFilter, setPhaseFilter] = useState("全部")
  const [purposeFilter, setPurposeFilter] = useState("全部")

  const totalPages = Math.ceil(total / PAGE_SIZE)

  const load = useCallback(async (p: number) => {
    setLoading(true)
    const res = await apiGet<{ projects: Project[]; total: number; page: number; pageSize: number; totalPages: number }>(
      `/api/projects?page=${p}&pageSize=${PAGE_SIZE}`
    )
    if (res.ok) {
      setProjects(res.data.projects)
      setTotal(res.data.total)
      setPage(res.data.page)
    }
    setLoading(false)
  }, [])

  useEffect(() => { load(1) }, [load])

  // 搜索 / 筛选变化时回到第 1 页
  useEffect(() => { load(1) }, [load, search, phaseFilter, purposeFilter])

  const filtered = useMemo(() => {
    let result = [...projects]
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      result = result.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.projectNumber ?? "").toLowerCase().includes(q),
      )
    }
    if (phaseFilter !== "全部") {
      result = result.filter((p) => (p.status?.phase || "draft") === phaseFilter)
    }
    if (purposeFilter !== "全部") {
      result = result.filter((p) => p.basicInfo?.valuationPurpose === purposeFilter)
    }
    return result
  }, [projects, search, phaseFilter, purposeFilter])

  const hasActiveFilters = search.trim() || phaseFilter !== "全部" || purposeFilter !== "全部"

  return (
    <div className="page-shell">
      <div className="page-shell__inner mx-auto w-full max-w-[1400px] px-6 py-6 md:px-8 md:py-7">
        {/* 标题栏 */}
        <header className="page-shell__header">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                <Building2 className="h-4 w-4" />
              </div>
              <h1 className="page-shell__title">项目管理</h1>
            </div>
            <p className="page-shell__subtitle">
              {loading ? "加载中…" : `共 ${total} 个项目`}
            </p>
          </div>
          <Button asChild>
            <Link href="/projects/new">
              <Plus className="mr-1.5 h-4 w-4" />
              新建评估项目
            </Link>
          </Button>
        </header>

        {/* 工具栏 */}
        {!loading && total > 0 && (
          <div className="page-shell__toolbar">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="搜索项目名称 / 编号..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select value={phaseFilter} onValueChange={setPhaseFilter}>
              <SelectTrigger className="w-[140px]">
                <SelectValue placeholder="所有阶段" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="全部">所有阶段</SelectItem>
                {Object.entries(PHASE_LABEL).map(([key, label]) => (
                  <SelectItem key={key} value={key}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={purposeFilter} onValueChange={setPurposeFilter}>
              <SelectTrigger className="w-[150px]">
                <SelectValue placeholder="所有估价目的" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="全部">所有估价目的</SelectItem>
                {PURPOSE_DICT.map((p) => (
                  <SelectItem key={p} value={p}>{p}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => { setSearch(""); setPhaseFilter("全部"); setPurposeFilter("全部"); }}
              >
                <X className="mr-1 h-3.5 w-3.5" />
                清除筛选
              </Button>
            )}
          </div>
        )}

        {/* 加载态 */}
        {loading && (
          <Card className="bg-white shadow-sm">
            <CardContent className="p-0">
              <div className="space-y-3 p-6">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="h-12 rounded-md bg-muted animate-pulse" />
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* 空状态 */}
        {!loading && total === 0 && (
          <Card className="bg-white shadow-sm">
            <CardContent className="flex flex-col items-center justify-center py-20">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted mb-5">
                <FolderOpen className="h-8 w-8 text-muted-foreground/40" />
              </div>
              <h3 className="text-lg font-semibold text-foreground mb-1">暂无评估项目</h3>
              <p className="text-sm text-muted-foreground mb-6">
                您还没有创建任何估价项目，请点击新建开始工作
              </p>
              <Button asChild>
                <Link href="/projects/new">
                  <Plus className="mr-1.5 h-4 w-4" />
                  新建评估项目
                </Link>
              </Button>
            </CardContent>
          </Card>
        )}

        {/* 数据表格 */}
        {!loading && total > 0 && (
          <Card className="bg-white shadow-sm">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-[150px]">项目编号</TableHead>
                    <TableHead className="w-[28%]">项目名称</TableHead>
                    <TableHead className="w-[12%]">估价目的</TableHead>
                    <TableHead className="w-[120px]">当前阶段</TableHead>
                    <TableHead className="w-[200px]">进度</TableHead>
                    <TableHead className="w-[150px]">更新时间</TableHead>
                    <TableHead className="w-[80px] text-right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="h-32 text-center">
                        <div className="flex flex-col items-center gap-2">
                          <Search className="h-6 w-6 text-muted-foreground/40" />
                          <p className="text-sm text-muted-foreground">没有找到匹配的项目</p>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    filtered.map((p) => {
                      const phase = p.status?.phase || "draft"
                      const progress = phaseProgress(phase)
                      return (
                        <TableRow key={p.id}>
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            {p.projectNumber || p.id.slice(0, 8)}
                          </TableCell>
                          <TableCell>
                            <Link
                              href={`/projects/${p.id}`}
                              className="font-medium text-foreground hover:text-primary transition-colors"
                            >
                              {p.name}
                            </Link>
                            <div className="text-xs text-muted-foreground mt-0.5">
                              {p.address || p.propertyType || ""}
                            </div>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {p.basicInfo?.valuationPurpose || "—"}
                          </TableCell>
                          <TableCell>
                            <Badge variant={PHASE_VARIANT[phase] ?? "secondary"}>
                              {PHASE_LABEL[phase] ?? phase}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Progress value={progress} className="h-1.5 w-24" />
                              <span className="text-xs tabular-nums text-muted-foreground w-8">
                                {progress}%
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {fmtDate(p.updatedAt)}
                          </TableCell>
                          <TableCell className="text-right">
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
                                    if (confirm(`确定要删除项目「${p.name}」吗？`)) {
                                      // TODO: 调用删除 API
                                    }
                                  }}
                                >
                                  <Trash2 className="mr-2 h-4 w-4" />
                                  删除项目
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>

            {/* 分页器 */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-5 py-3">
                <p className="text-xs text-muted-foreground">
                  第 {page} / {totalPages} 页，共 {total} 条
                </p>
                <div className="flex items-center gap-1">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    disabled={page <= 1}
                    onClick={() => load(page - 1)}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1)
                    .filter((n) => n === 1 || n === totalPages || Math.abs(n - page) <= 1)
                    .reduce<(number | "...")[]>((acc, n, idx, arr) => {
                      if (idx > 0 && n - (arr[idx - 1] as number) > 1) acc.push("...")
                      acc.push(n)
                      return acc
                    }, [])
                    .map((item, i) =>
                      item === "..." ? (
                        <span key={`dots-${i}`} className="px-1 text-xs text-muted-foreground">…</span>
                      ) : (
                        <Button
                          key={item}
                          variant={item === page ? "default" : "outline"}
                          size="icon"
                          className="h-8 w-8 text-xs"
                          onClick={() => load(item as number)}
                        >
                          {item}
                        </Button>
                      )
                    )}
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    disabled={page >= totalPages}
                    onClick={() => load(page + 1)}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </Card>
        )}
      </div>
    </div>
  )
}
