import { CircleDot, FileSearch, MapPinned, PenLine } from "lucide-react"
import { cn } from "@/lib/utils"

const TASKS = [
  { icon: MapPinned, title: "现场查勘 · 浦东陆家嘴商办", due: "今天 14:00", level: "急", tone: "high" },
  { icon: FileSearch, title: "案例比对 · 静安住宅项目", due: "明天", level: "中", tone: "mid" },
  { icon: PenLine, title: "报告复核 · 虹桥综合体", due: "6月22日", level: "中", tone: "mid" },
  { icon: CircleDot, title: "委托资料补充 · 临港厂房", due: "6月24日", level: "低", tone: "low" },
]

const toneMap: Record<string, string> = {
  high: "bg-destructive/15 text-destructive",
  mid: "bg-chart-4/20 text-chart-4",
  low: "bg-muted text-muted-foreground",
}

export function TaskList() {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold tracking-tight">我的待办</h3>
        <button className="text-sm text-primary hover:underline">查看全部</button>
      </div>
      <ul className="mt-4 space-y-2">
        {TASKS.map((t) => (
          <li
            key={t.title}
            className="flex items-center gap-3 rounded-lg border border-transparent p-2.5 transition-colors hover:border-border hover:bg-accent/40"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground/70">
              <t.icon className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{t.title}</div>
              <div className="text-xs text-muted-foreground">截止 {t.due}</div>
            </div>
            <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", toneMap[t.tone])}>{t.level}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
