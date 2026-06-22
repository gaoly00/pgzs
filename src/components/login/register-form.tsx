"use client"

import { Eye, EyeOff, Loader2, Lock, User, UserPlus } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { toast } from "sonner"

interface RegisterFormProps {
  onSuccess: () => void
}

export function RegisterForm({ onSuccess }: RegisterFormProps) {
  const [showPwd, setShowPwd] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [loading, setLoading] = useState(false)
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [errors, setErrors] = useState<{
    username?: string
    password?: string
    confirm?: string
  }>({})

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
    if (password !== confirmPassword) {
      e.confirm = "两次输入的密码不一致"
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!validate()) return

    setLoading(true)
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      })
      const data = await res.json()

      if (!res.ok) {
        toast.error("注册失败", { description: data.error || "请稍后重试" })
        return
      }

      toast.success("注册成功", { description: "请使用新账号登录" })
      onSuccess()
    } catch {
      toast.error("网络错误", { description: "请检查网络连接后重试" })
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="reg-username" className="text-base text-foreground">
          账号
        </Label>
        <div className="relative">
          <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="reg-username"
            value={username}
            onChange={(e) => {
              setUsername(e.target.value)
              setErrors((p) => ({ ...p, username: undefined }))
            }}
            placeholder="字母+数字，至少6位"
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
        <Label htmlFor="reg-password" className="text-base text-foreground">
          密码
        </Label>
        <div className="relative">
          <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="reg-password"
            type={showPwd ? "text" : "password"}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
              setErrors((p) => ({ ...p, password: undefined }))
            }}
            placeholder="至少6个字符"
            autoComplete="new-password"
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

      <div className="space-y-2">
        <Label htmlFor="reg-confirm" className="text-base text-foreground">
          确认密码
        </Label>
        <div className="relative">
          <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="reg-confirm"
            type={showConfirm ? "text" : "password"}
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value)
              setErrors((p) => ({ ...p, confirm: undefined }))
            }}
            placeholder="再次输入密码"
            autoComplete="new-password"
            className="h-12 pl-10 pr-10 text-base"
          />
          <button
            type="button"
            onClick={() => setShowConfirm((v) => !v)}
            aria-label={showConfirm ? "隐藏确认密码" : "显示确认密码"}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
          >
            {showConfirm ? (
              <EyeOff className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
          </button>
        </div>
        {errors.confirm && (
          <p className="text-xs text-destructive">{errors.confirm}</p>
        )}
      </div>

      <Button
        type="submit"
        disabled={loading}
        className="h-12 w-full text-lg font-bold"
      >
        {loading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" /> 正在注册…
          </>
        ) : (
          "立即注册"
        )}
      </Button>

      <p className="text-center text-xs text-muted-foreground">
        注册即代表同意{" "}
        <span className="text-foreground/70">服务协议</span> 与{" "}
        <span className="text-foreground/70">隐私政策</span>
      </p>
    </form>
  )
}
