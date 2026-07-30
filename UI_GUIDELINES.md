# SmartVal 页面开发规范

> 本规范是 SmartVal 前端 UI 的唯一权威标准。所有新增页面、组件修改、AI 生成代码
> **必须**遵循本规范。违反规范的代码会被 ESLint 警告，且无法通过 code review。
>
> 最近更新：2026-06-19 · 主色：Indigo `#5E6AD2`

---

## 1. 核心原则

1. **一个页面 = 一个 PageShell**。dashboard 下所有页面必须用 `<PageShell>` 包裹。
2. **颜色只用语义 token**。禁止 `text-blue-600` `bg-slate-100` 等调色板色。
3. **字号、间距、圆角走 token**。不临时写 `text-[17px]` `p-[13px]`。
4. **组件优先复用**。StatCard / StatusBadge / EmptyState / NumberDisplay 已建好，不要重造。

---

## 2. 颜色 Token 速查

### 主色与中性色
| Token | 用途 | 浅色值 |
|-------|------|--------|
| `text-primary` / `bg-primary` | 主操作、激活态 | `#5E6AD2` |
| `text-foreground` | 主文字 | `#18182B` |
| `text-muted-foreground` | 次要文字、标签 | `#8B8B9E` |
| `bg-background` | 页面背景 | `#F8F8FB` |
| `bg-card` | 卡片背景 | `#FFFFFF` |
| `bg-muted` | 次级背景、表头 | `#F2F2F7` |
| `bg-accent` | 主色柔背景 | `#EDEDFD` |
| `border-border` | 默认边框 | `#E8E8F0` |
| `text-destructive` / `bg-destructive` | 错误、删除 | `#EF4444` |

### 语义色（含柔背景）
| Token (前景/背景) | 用途 | 值 |
|-------------------|------|-----|
| `text-success` / `bg-success-soft` | 成功、完成 | `#16A34A` / `#EAFBEF` |
| `text-warning` / `bg-warning-soft` | 警告、待审核 | `#D97706` / `#FFF4E0` |
| `text-info` / `bg-info-soft` | 信息、进行中 | `#5E6AD2` / `#EDEDFD` |
| `text-error` / `bg-error-soft` | 错误、失败 | `#EF4444` / `#FEECEC` |

> **禁止**：`text-emerald-600` `bg-amber-50` `text-red-500` `bg-blue-100` 等所有
> Tailwind 调色板色。ESLint 会警告。

---

## 3. 字号层级

| 类 | 大小 | 用途 |
|----|------|------|
| `text-lg` | 18px | 页面标题（PageShell title，固定） |
| `text-base` | 16px | 卡片标题、Section 标题 |
| `text-sm` | 14px | 正文、表格内容（默认） |
| `text-[13px]` | 13px | 次要文字、表格辅助信息 |
| `text-xs` | 12px | 标签、徽章、表头 |
| `text-[11px]` | 11px | 大写小标签（uppercase tracking-wider） |

> 页面标题**统一 18px**，由 PageShell 控制，不要自己写 `text-2xl`。

---

## 4. 间距系统

基础单位 4px。使用 Tailwind 默认 spacing scale：
- `gap-2` (8px) · `gap-3` (12px) · `gap-4` (16px) · `gap-6` (24px)
- `p-4` (16px) · `p-5` (20px) · `p-6` (24px)
- 页面内边距由 PageShell 统一为 `px-6 py-6`（md: `px-8 py-7`）

---

## 5. PageShell 用法

```tsx
import { PageShell, StatCard, StatusBadge, EmptyState, NumberDisplay } from '@/components/layout/page-shell';

export default function MyPage() {
  return (
    <PageShell
      title="页面标题"
      subtitle="可选的副标题"
      icon={SomeIcon}
      actions={<Button>主操作</Button>}
      toolbar={
        <>
          <Input placeholder="搜索..." />
          <Select>...</Select>
        </>
      }
    >
      {/* 内容区：卡片、表格、表单 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="项目总数" value={12} tone="info" icon={Building2} />
      </div>
    </PageShell>
  );
}
```

### PageShell 属性
| 属性 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `title` | string | ✅ | 页面标题，18px |
| `subtitle` | ReactNode | | 副标题 |
| `icon` | LucideIcon | | 标题左侧图标 |
| `actions` | ReactNode | | 右上角操作按钮 |
| `toolbar` | ReactNode | | 标题下方的搜索/筛选栏 |
| `maxWidth` | 'narrow'\|'default'\|'wide' | | 内容最大宽度，默认 1400px |

---

## 6. 组件用法

### StatCard — 统计卡片（白卡 + 左侧语义色条）
```tsx
<StatCard
  label="评估总价"
  value={1250000}
  prefix="¥"
  suffix="元"
  tone="primary"   // primary | success | warning | info | error
  icon={TrendingUp}
  trend={<span className="text-success">+12%</span>}
/>
```

### StatusBadge — 状态徽章
```tsx
<StatusBadge tone="success">已完成</StatusBadge>
<StatusBadge tone="warning">待审核</StatusBadge>
<StatusBadge tone="info">进行中</StatusBadge>
<StatusBadge tone="neutral">草稿</StatusBadge>
```

### EmptyState — 空状态
```tsx
<EmptyState
  icon={Building2}
  title="暂无项目"
  description="创建你的第一个估价项目"
  action={<Button>新建项目</Button>}
/>
```

### NumberDisplay — 数字显示（千分位 + 等宽）
```tsx
<NumberDisplay value={1250000} prefix="¥ " suffix=" 元" decimals={2} />
// 输出：¥ 1,250,000.00 元（等宽对齐，表格必备）
```

---

## 7. 工作台子页面

`projects/[id]/*` 下的子页面，如果渲染独立组件，用 `<WorkspacePanel>` 或直接让组件自己管理布局（组件内部应使用 `bg-background` + `px-8 py-5`）。

工作台 layout 已移除 `-m-4` hack，改为 `h-full overflow-hidden`。

---

## 8. 弹窗宽度规范

| 尺寸 | 宽度 | 用途 |
|------|------|------|
| `sm` | `max-w-sm` (384px) | 确认对话框 |
| `md` | `max-w-lg` (512px) | 数据编辑表单（默认） |
| `lg` | `max-w-2xl` (672px) | 复杂表单、项目配置 |
| `xl` | `max-w-4xl` (896px) | 预览、多步骤 |

---

## 9. 图标尺寸

| 场景 | 尺寸 |
|------|------|
| 导航菜单图标 | `h-4 w-4` (16px) |
| 行内图标（按钮内、表格操作） | `h-4 w-4` (16px) |
| 卡片标题图标 | `h-5 w-5` (20px) |
| StatCard 图标 | `h-4 w-4` (16px) |
| 空状态插图 | `h-12 w-12` (48px) |

---

## 10. 新增页面 Checklist

新增一个页面时，对照此清单：

- [ ] 用 `<PageShell>` 包裹，title 必填
- [ ] 颜色只用语义 token，无 `text-blue-*` 等
- [ ] 标题 18px（PageShell 自动处理，不要覆盖）
- [ ] 统计数字用 `<NumberDisplay>`
- [ ] 空状态用 `<EmptyState>`
- [ ] 状态标签用 `<StatusBadge>`
- [ ] 统计卡片用 `<StatCard>`
- [ ] 表单输入框用 shadcn `<Input>`，不自定义 inputCl()
- [ ] `npm run build` 通过
- [ ] `npx eslint <文件>` 无调色板色警告

---

## 11. ESLint 防漂移规则

已配置自定义规则（`eslint.config.mjs`）：

- **`no-restricted-syntax`**：检测 `className` 中的调色板色（`text-red-500` 等），
  触发 warning，提示使用语义 token。

未来可追加：PageShell 包裹强制检查（通过 AST 分析 page.tsx 是否包含 PageShell）。

---

**维护者**：UI Designer · 如有规范疑问，优先参考 `src/components/layout/page-shell.tsx` 源码。
