"use client"

import { useState } from "react"
import { BrandLogo, BrandMark } from "@/components/brand-logo"
import { ThemeToggle } from "@/components/theme-toggle"
import { HeroCarousel } from "@/components/login/hero-carousel"
import { LoginForm } from "@/components/login/login-form"
import { RegisterForm } from "@/components/login/register-form"

export function LoginScreen() {
  const [isLogin, setIsLogin] = useState(true)

  return (
    <main className="flex min-h-svh w-full bg-slate-900">
      {/* 左侧视觉区 */}
      <section className="relative hidden w-0 overflow-hidden lg:block lg:w-[58%]">
        {/* Logo — 绝对定位固定在左上角，不受轮播布局影响 */}
        <div className="absolute top-10 left-10 z-20">
          <BrandLogo className="scale-125 origin-left" textClassName="text-white" />
        </div>
        {/* 轮播文字 — 独立垂直居中 */}
        <div className="flex h-full flex-col justify-center px-10 pb-24">
          <HeroCarousel />
        </div>
      </section>

      {/* 右侧表单区 */}
      <section className="relative flex w-full flex-1 items-center justify-center px-5 py-10 sm:px-10">
        <div className="grid-lines pointer-events-none absolute inset-0 opacity-[0.03]" />
        <ThemeToggle className="absolute right-5 top-5 z-20" />

        <div className="relative z-10 w-full max-w-lg">
          <div className="mb-8 flex flex-col items-center text-center lg:hidden">
            <BrandMark className="mb-3 h-12 w-12" />
            <h2 className="text-xl font-semibold text-white">评估助手</h2>
            <p className="text-sm text-slate-400">房地产评估作业平台</p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-2xl sm:p-10">
            <div className="mb-7">
              <h2 className="text-3xl font-semibold tracking-tight text-slate-900">
                {isLogin ? "欢迎登录" : "创建账号"}
              </h2>
            </div>

            {isLogin ? (
              <LoginForm />
            ) : (
              <RegisterForm onSuccess={() => setIsLogin(true)} />
            )}

            {/* 登录 / 注册切换 */}
            <div className="mt-6 pt-5 border-t border-slate-200 text-center text-sm text-slate-500">
              {isLogin ? (
                <>
                  没有账号？{" "}
                  <button
                    type="button"
                    onClick={() => setIsLogin(false)}
                    className="text-primary hover:underline font-medium transition-colors"
                  >
                    立即注册
                  </button>
                </>
              ) : (
                <>
                  已有账号？{" "}
                  <button
                    type="button"
                    onClick={() => setIsLogin(true)}
                    className="text-primary hover:underline font-medium transition-colors"
                  >
                    返回登录
                  </button>
                </>
              )}
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-slate-500">
            © {new Date().getFullYear()} 评估助手 · 专业的房地产评估作业平台
          </p>
        </div>
      </section>
    </main>
  )
}
