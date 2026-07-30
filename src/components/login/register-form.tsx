"use client"

import { Building2, Eye, EyeOff, Loader2, Lock, User } from "lucide-react"
import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { toast } from "sonner"
import institutions from "@/data/cirea-institutions-2025.json"
import { validateDisplayName } from "@/lib/auth/validators"
import { normalizeInstitutionName } from "@/lib/institution-name"

interface RegisterFormProps {
  onSuccess: () => void
}

export function RegisterForm({ onSuccess }: RegisterFormProps) {
  const [showPwd, setShowPwd] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [loading, setLoading] = useState(false)
  const [institutionName, setInstitutionName] = useState("")
  const [institutionFocused, setInstitutionFocused] = useState(false)
  const [displayName, setDisplayName] = useState("")
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [errors, setErrors] = useState<{
    institutionName?: string
    displayName?: string
    username?: string
    password?: string
    confirm?: string
  }>({})

  const institutionSuggestions = useMemo(() => {
    const query = normalizeInstitutionName(institutionName)
    if (query.length < 2) return []

    return institutions
      .filter((institution) => normalizeInstitutionName(institution).includes(query))
      .sort((left, right) => {
        const leftStartsWith = normalizeInstitutionName(left).startsWith(query)
        const rightStartsWith = normalizeInstitutionName(right).startsWith(query)
        return Number(rightStartsWith) - Number(leftStartsWith)
      })
      .slice(0, 6)
  }, [institutionName])

  const showInstitutionSuggestions = institutionFocused && institutionSuggestions.length > 0

  function validate(): boolean {
    const e: typeof errors = {}
    const institution = institutionName.trim()
    if (institution.length < 4) {
      e.institutionName = "请输入机构全称"
    } else if (institution.length > 100) {
      e.institutionName = "机构全称不能超过 100 个字符"
    }
    const displayNameResult = validateDisplayName(displayName)
    if (!displayNameResult.valid) {
      e.displayName = displayNameResult.error
    }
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
        body: JSON.stringify({
          institutionName: institutionName.trim(),
          displayName: displayName.trim(),
          username: username.trim(),
          password,
        }),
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
        <Label htmlFor="reg-institution" className="text-base text-foreground">
          机构全称
        </Label>
        <div className="relative">
          <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="reg-institution"
            value={institutionName}
            onChange={(event) => {
              setInstitutionName(event.target.value)
              setErrors((previous) => ({ ...previous, institutionName: undefined }))
            }}
            onFocus={() => setInstitutionFocused(true)}
            onBlur={() => setInstitutionFocused(false)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setInstitutionFocused(false)
            }}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showInstitutionSuggestions}
            aria-controls={showInstitutionSuggestions ? "institution-suggestions" : undefined}
            placeholder="请输入机构全称"
            autoComplete="organization"
            autoFocus
            className="h-12 pl-10 text-base"
          />
          {showInstitutionSuggestions && (
            <div
              id="institution-suggestions"
              role="listbox"
              className="absolute inset-x-0 top-[calc(100%+4px)] z-50 max-h-56 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
            >
              {institutionSuggestions.map((institution) => (
                <button
                  key={institution}
                  type="button"
                  role="option"
                  aria-selected={institution === institutionName}
                  className="block w-full rounded-sm px-3 py-2 text-left text-sm leading-5 hover:bg-accent focus:bg-accent focus:outline-none"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setInstitutionName(institution)
                    setInstitutionFocused(false)
                  }}
                >
                  {institution}
                </button>
              ))}
            </div>
          )}
        </div>
        {errors.institutionName && (
          <p className="text-xs text-destructive">{errors.institutionName}</p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="reg-display-name" className="text-base text-foreground">
          姓名
        </Label>
        <div className="relative">
          <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="reg-display-name"
            value={displayName}
            onChange={(event) => {
              setDisplayName(event.target.value)
              setErrors((previous) => ({ ...previous, displayName: undefined }))
            }}
            placeholder="请输入姓名"
            autoComplete="name"
            className="h-12 pl-10 text-base"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          建议使用真实姓名，便于同事在审核流程中识别你
        </p>
        {errors.displayName && (
          <p className="text-xs text-destructive">{errors.displayName}</p>
        )}
      </div>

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
