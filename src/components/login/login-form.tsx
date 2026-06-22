"use client"

import { Eye, EyeOff, Loader2, Lock, RefreshCw, ShieldCheck, User } from "lucide-react"
import { useRouter } from "next/navigation"
import { useCallback, useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { toast } from "sonner"

export function LoginForm() {
  const router = useRouter()
  const [showPwd, setShowPwd] = useState(false)
  const [loading, setLoading] = useState(false)
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [captchaInput, setCaptchaInput] = useState("")
  const [errors, setErrors] = useState<{ username?: string; password?: string }>({})

  // 验证码图片刷新 key（变更时触发 <img> 重新请求）
  const [captchaKey, setCaptchaKey] = useState(0)
  const refreshCaptcha = useCallback(() => {
    setCaptchaKey((k) => k + 1)
    setCaptchaInput("")
  }, [])

  function validate(): boolean {
    const e: typeof errors = {}
    const trimmed = username.trim()
    if (!trimmed || trimmed.length < 6) {
      e.username = "账号至少 6 个字符"
    } else if (!/^[A-Za-z0-9]{6,}$/.test(trimmed)) {
      e.username = "仅允许字母和数字"
    }
    if (!password || password.length < 6) {
      e.password = "密码至少 6 个字符"
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()

    // 前端基础拦截：验证码不能为空
    if (!captchaInput.trim()) {
      toast.error("登录失败", { description: "请输入验证码" })
      refreshCaptcha()
      return
    }

    if (!validate()) return

    setLoading(true)
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // 验证码随账号密码一起发送到后端，由后端进行真实校验
        body: JSON.stringify({
          username: username.trim(),
          password,
          captcha: captchaInput.trim(),
        }),
      })
      const data = await res.json()

      if (!res.ok) {
        // 验证码错误时自动刷新
        if (data.error?.includes("验证码")) {
          refreshCaptcha()
        }
        const desc = data.error || "请检查账号或密码是否正确"
        toast.error("登录失败", {
          description: desc === "登录失败" ? "请检查账号或密码是否正确" : desc,
        })
        return
      }

      toast.success("登录成功", { description: `欢迎回来，${data.username}` })
      router.push("/projects")
      router.refresh()
    } catch {
      toast.error("网络错误", { description: "请检查网络连接后重试" })
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="username" className="text-base text-foreground">
          账号
        </Label>
        <div className="relative">
          <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="username"
            value={username}
            onChange={(e) => {
              setUsername(e.target.value)
              setErrors((p) => ({ ...p, username: undefined }))
            }}
            placeholder="请输入估价师账号"
            autoComplete="username"
            autoFocus
            className="h-12 pl-10 text-base"
          />
        </div>
        {errors.username && (
          <p className="text-xs text-destructive">{errors.username}</p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="password" className="text-base text-foreground">
          密码
        </Label>
        <div className="relative">
          <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="password"
            type={showPwd ? "text" : "password"}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
              setErrors((p) => ({ ...p, password: undefined }))
            }}
            placeholder="请输入登录密码"
            autoComplete="current-password"
            className="h-12 pl-10 pr-10 text-base"
          />
          <button
            type="button"
            onClick={() => setShowPwd((v) => !v)}
            aria-label={showPwd ? "隐藏密码" : "显示密码"}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
          >
            {showPwd ? (
              <EyeOff className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
          </button>
        </div>
        {errors.password && (
          <p className="text-xs text-destructive">{errors.password}</p>
        )}
      </div>

      {/* 验证码 — 后端生成 SVG，HttpOnly Cookie 存储文本 */}
      <div className="space-y-2">
        <Label htmlFor="captcha" className="text-base text-foreground">
          验证码
        </Label>
        <div className="flex gap-3">
          <div className="relative flex-1">
            <ShieldCheck className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="captcha"
              value={captchaInput}
              onChange={(e) => setCaptchaInput(e.target.value)}
              placeholder="请输入右侧验证码"
              className="h-12 pl-10 text-base"
            />
          </div>
          <button
            type="button"
            onClick={refreshCaptcha}
            className="group relative h-12 w-28 shrink-0 overflow-hidden rounded-md border border-border bg-secondary/60 select-none"
            aria-label="点击刷新验证码"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/auth/captcha?t=${captchaKey}`}
              alt="验证码"
              className="h-full w-full object-cover"
            />
            <RefreshCw className="absolute right-1 top-1 h-3 w-3 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between pt-1">
        <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
          <Checkbox defaultChecked id="remember" />
          记住密码
        </label>
        {/* TODO: forgot-password 页面待翻新，暂时隐藏 */}
        <button type="button" className="hidden text-sm text-primary hover:underline">
          忘记密码？
        </button>
      </div>

      <Button
        type="submit"
        disabled={loading}
        className="h-12 w-full text-lg font-bold"
      >
        {loading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" /> 正在登录…
          </>
        ) : (
          "登 录"
        )}
      </Button>

      <p className="text-center text-xs text-muted-foreground">
        登录即代表同意{" "}
        <span className="text-foreground/70">服务协议</span> 与{" "}
        <span className="text-foreground/70">隐私政策</span>
      </p>
    </form>
  )
}
