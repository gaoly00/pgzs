const DATA = [
  { m: "1月", v: 42 },
  { m: "2月", v: 38 },
  { m: "3月", v: 55 },
  { m: "4月", v: 61 },
  { m: "5月", v: 49 },
  { m: "6月", v: 72 },
  { m: "7月", v: 68 },
  { m: "8月", v: 84 },
  { m: "9月", v: 79 },
  { m: "10月", v: 92 },
  { m: "11月", v: 88 },
  { m: "12月", v: 96 },
]

export function ValuationChart() {
  const max = Math.max(...DATA.map((d) => d.v))

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-start justify-between">
        <div>
          <h3 className="font-semibold tracking-tight">估价业务量趋势</h3>
          <p className="text-sm text-muted-foreground">近 12 个月已出具报告数量</p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-border p-0.5 text-xs">
          <span className="rounded-md bg-primary px-2.5 py-1 font-medium text-primary-foreground">月</span>
          <span className="px-2.5 py-1 text-muted-foreground">季</span>
          <span className="px-2.5 py-1 text-muted-foreground">年</span>
        </div>
      </div>

      <div className="mt-6 flex h-52 items-end gap-2">
        {DATA.map((d) => (
          <div key={d.m} className="group flex h-full flex-1 flex-col items-center justify-end gap-2">
            <div
              className="relative w-full rounded-t-md bg-primary/80 transition-all group-hover:bg-primary"
              style={{ height: `${(d.v / max) * 88 + 6}%` }}
            >
              <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-xs font-medium tabular-nums opacity-0 transition-opacity group-hover:opacity-100">
                {d.v}
              </span>
            </div>
            <span className="text-[10px] text-muted-foreground">{d.m}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
