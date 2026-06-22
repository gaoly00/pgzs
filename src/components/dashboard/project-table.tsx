import { MoreHorizontal } from "lucide-react"
import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"

type Status = "查勘中" | "测算中" | "复核中" | "已完成"

const PROJECTS: {
  id: string
  name: string
  type: string
  method: string
  status: Status
  progress: number
  appraiser: string
}[] = [
  { id: "PG-2406-018", name: "陆家嘴中心甲级写字楼", type: "商业办公", method: "收益法", status: "测算中", progress: 64, appraiser: "李承业" },
  { id: "PG-2406-016", name: "静安府邸高端住宅", type: "住宅", method: "市场比较法", status: "查勘中", progress: 28, appraiser: "王敏" },
  { id: "PG-2406-014", name: "虹桥国际商务综合体", type: "综合体", method: "假设开发法", status: "复核中", progress: 88, appraiser: "张立" },
  { id: "PG-2406-011", name: "临港现代化标准厂房", type: "工业", method: "成本法", status: "已完成", progress: 100, appraiser: "陈昊" },
  { id: "PG-2406-009", name: "徐汇滨江公寓资产包", type: "住宅", method: "市场比较法", status: "测算中", progress: 52, appraiser: "李承业" },
]

const statusTone: Record<Status, string> = {
  查勘中: "bg-chart-2/15 text-chart-2",
  测算中: "bg-primary/15 text-primary",
  复核中: "bg-chart-4/20 text-chart-4",
  已完成: "bg-chart-3/15 text-chart-3",
}

export function ProjectTable() {
  return (
    <div className="rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between p-5">
        <div>
          <h3 className="font-semibold tracking-tight">估价项目</h3>
          <p className="text-sm text-muted-foreground">最近受理与进行中的评估项目</p>
        </div>
        <button className="text-sm text-primary hover:underline">查看全部</button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-y border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
              <th className="px-5 py-3 font-medium">项目编号 / 名称</th>
              <th className="px-5 py-3 font-medium">类型</th>
              <th className="px-5 py-3 font-medium">估价方法</th>
              <th className="px-5 py-3 font-medium">状态</th>
              <th className="px-5 py-3 font-medium">进度</th>
              <th className="px-5 py-3 font-medium">主办估价师</th>
              <th className="px-5 py-3" />
            </tr>
          </thead>
          <tbody>
            {PROJECTS.map((p) => (
              <tr key={p.id} className="border-b border-border/60 last:border-0 transition-colors hover:bg-accent/40">
                <td className="px-5 py-3.5">
                  <div className="font-medium text-foreground">{p.name}</div>
                  <div className="font-mono text-xs text-muted-foreground">{p.id}</div>
                </td>
                <td className="px-5 py-3.5 text-muted-foreground">{p.type}</td>
                <td className="px-5 py-3.5 text-muted-foreground">{p.method}</td>
                <td className="px-5 py-3.5">
                  <span className={cn("inline-flex rounded-md px-2 py-0.5 text-xs font-medium", statusTone[p.status])}>
                    {p.status}
                  </span>
                </td>
                <td className="px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <Progress value={p.progress} className="h-1.5 w-20" />
                    <span className="w-9 text-xs tabular-nums text-muted-foreground">{p.progress}%</span>
                  </div>
                </td>
                <td className="px-5 py-3.5 text-muted-foreground">{p.appraiser}</td>
                <td className="px-5 py-3.5 text-right">
                  <button className="text-muted-foreground hover:text-foreground" aria-label="更多操作">
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
