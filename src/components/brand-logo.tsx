import { cn } from "@/lib/utils"

export function BrandMark({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "flex aspect-square items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/30",
        className,
      )}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-[58%] w-[58%]" strokeWidth={1.8} stroke="currentColor">
        <path d="M3 10.5 12 4l9 6.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M5 9.5V20h14V9.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M9.5 20v-5h5v5" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="12" cy="11.5" r="1.1" fill="currentColor" stroke="none" />
      </svg>
    </div>
  )
}

export function BrandLogo({
  className,
  textClassName,
  subtitle = true,
}: {
  className?: string
  textClassName?: string
  subtitle?: boolean
}) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <BrandMark className="h-10 w-10" />
      <div className="leading-tight">
        <div className={cn("text-lg font-semibold tracking-tight", textClassName)}>
          评估<span className="text-primary">助手</span>
        </div>
        {subtitle && <div className="text-xs text-muted-foreground">房地产评估作业平台</div>}
      </div>
    </div>
  )
}
