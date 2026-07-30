import { ArrowDownRight, ArrowUpRight, ClipboardList, Clock, FileCheck2, Wallet } from "lucide-react"
import { cn } from "@/lib/utils"

const STATS = [
  { label: "进行中项目", value: "12", delta: "+3", up: true, icon: ClipboardList, hint: "较上月" },
  { label: "待办评估任务", value: "28", delta: "-5", up: false, icon: Clock, hint: "较上周" },
  { label: "本月出具报告", value: "46", delta: "+12%", up: true, icon: FileCheck2, hint: "环比" },
  { label: "估价总值（亿元）", value: "8.74", delta: "+6.2%", up: true, icon: Wallet, hint: "本月累计" },
]

export function StatCards() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {STATS.map((s) => (
        <div key={s.label} className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <s.icon className="h-4.5 w-4.5" />
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium",
                s.up ? "bg-chart-3/15 text-chart-3" : "bg-destructive/15 text-destructive",
              )}
            >
              {s.up ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
              {s.delta}
            </span>
          </div>
          <div className="mt-4 text-2xl font-semibold tracking-tight tabular-nums">{s.value}</div>
          <div className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            <span>{s.label}</span>
            <span className="text-xs">· {s.hint}</span>
          </div>
        </div>
      ))}
    </div>
  )
}
