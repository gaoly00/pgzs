"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Image from "next/image"
import { cn } from "@/lib/utils"

type Slide = {
  src: string
  alt: string
  eyebrow: string
  title: string
  highlight: string
  desc: string
}

const SLIDES: Slide[] = [
  {
    src: "/city-night.png",
    alt: "城市天际线夜景",
    eyebrow: "专业 · 高效 · 可信赖",
    title: "让每一次估价",
    highlight: "更专业、更精准",
    desc: "为执业估价师打造的线上化作业系统，把繁琐的评估流程沉淀为标准化、数据化的数字工作流。",
  },
  {
    src: "/bg-cbd.png",
    alt: "中央商务区夜景",
    eyebrow: "全流程线上化",
    title: "项目全周期",
    highlight: "一站式协同作业",
    desc: "项目立项、现场查勘、模型测算、报告编制与审核全流程在线流转，告别线下纸质流程。",
  },
  {
    src: "/bg-tower.png",
    alt: "现代玻璃幕墙楼宇",
    eyebrow: "合规可追溯",
    title: "全程留痕",
    highlight: "执业质量更有保障",
    desc: "评估全过程操作留痕、版本可回溯，满足执业规范与质量管控的合规要求。",
  },
  {
    src: "/bg-waterfront.png",
    alt: "滨水城市夜景",
    eyebrow: "团队高效协同",
    title: "多角色分工协作",
    highlight: "评估效率全面提升",
    desc: "估价师、复核人、项目负责人分工明确、实时协同，让团队作业更顺畅、交付更及时。",
  },
]

const INTERVAL = 6000

export function HeroCarousel() {
  const [active, setActive] = useState(0)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  const start = useCallback(() => {
    if (timer.current) clearInterval(timer.current)
    timer.current = setInterval(() => {
      setActive((i) => (i + 1) % SLIDES.length)
    }, INTERVAL)
  }, [])

  useEffect(() => {
    start()
    return () => {
      if (timer.current) clearInterval(timer.current)
    }
  }, [start])

  function goTo(i: number) {
    setActive(i)
    start()
  }

  const slide = SLIDES[active]

  return (
    <>
      {/* 轮播背景图 */}
      {SLIDES.map((s, i) => (
        <div key={s.src} className="absolute inset-0">
          <Image
            src={s.src}
            alt={s.alt}
            fill
            sizes="(min-width: 1024px) 58vw, 100vw"
            priority={i === 0}
            className={cn(
              "object-cover transition-opacity duration-1000 ease-in-out",
              i === active ? "opacity-100" : "opacity-0",
            )}
          />
        </div>
      ))}

      {/* 渐变遮罩 — 深色覆盖 */}
      <div className="absolute inset-0 bg-gradient-to-tr from-slate-900/95 via-slate-900/55 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-slate-900/85 to-transparent" />

      {/* 文案内容 — 宽大方阵居中，内部文字左对齐 */}
      <div className="relative z-10 w-full max-w-xl mx-auto">
        <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-slate-600/60 bg-slate-800/40 px-3 py-1 text-xs text-slate-300 backdrop-blur">
          {slide.eyebrow}
        </p>
        <h1
          key={active}
          className="animate-in fade-in slide-in-from-bottom-2 text-balance text-5xl font-semibold leading-tight tracking-tight text-white duration-700 xl:text-6xl"
        >
          {slide.title}
          <br />
          <span className="text-primary">{slide.highlight}</span>
        </h1>
        <p className="mt-4 max-w-md text-pretty leading-relaxed text-slate-300">{slide.desc}</p>

        {/* 轮播指示器 */}
        <div className="mt-8 flex items-center gap-2.5" role="tablist" aria-label="背景图切换">
          {SLIDES.map((s, i) => (
            <button
              key={s.src}
              type="button"
              role="tab"
              aria-selected={i === active}
              aria-label={`第 ${i + 1} 张：${s.eyebrow}`}
              onClick={() => goTo(i)}
              className={cn(
                "h-1.5 rounded-full transition-all duration-500",
                i === active ? "w-8 bg-primary" : "w-3 bg-white/25 hover:bg-white/40",
              )}
            />
          ))}
        </div>
      </div>
    </>
  )
}
