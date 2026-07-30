# AGENTS.md
## 工作流编排 (Workflow Orchestration)

### 1. 默认开启计划模式 (Plan Mode Default)
- 针对任何非琐碎任务（3步以上或涉及架构决策），必须进入计划模式。
- 如果执行过程中出现偏差，立即停止并重新规划——不要盲目推进。
- 计划模式不仅用于构建，也应涵盖验证步骤。
- 预先编写详细规范，以减少歧义。

### 2. Agent Team 与子代理策略 (Agent Team & Subagent Strategy)

**何时启用 Agent Team**
- 任务可拆解为 **2 个以上可并行执行**的专项工作流（如：前后端同步开发、安全/性能/测试三维审查）。
- 各专项的工作量足够独立，值得分配一个独立上下文窗口。
- 专项之间存在接口协调需求，需要 Teammates 互相通信（而非仅向调用方汇报）。

**Team Lead 职责**
- Team Lead 专注于**协调与汇总**，不直接承担具体编码任务。
- 在创建团队时，必须为每位 Teammate 主动注入完整上下文：**项目结构、编码规范、当前任务目标、相关文件路径或 API 约定**——Teammates 不继承主会话历史，一切依赖创建指令中的信息。
- 通过 `~/.Codex/tasks/{团队名}/` 下的共享任务列表管理**依赖关系**，确保被阻塞的任务在前置任务完成前不会被启动。
- 汇总各 Teammate 的输出，统一呈现给用户。

**Teammate 设计原则**
- 每位 Teammate 只承担**单一专项职责**（例如：安全漏洞、性能瓶颈、测试覆盖；或 backend、frontend）。
- 需要跨边界决策时（如 API 协议），利用 **Teammate 间直接消息通信**进行协调，而非全部上报 Team Lead 中转。
- Teammate 完成后向 Team Lead 汇报结果，由 Team Lead 做最终整合。

**何时退化为传统子代理（而非 Agent Team）**
- 调研、探索、数据收集等**轻量级单次任务**。
- 任务间无横向通信需求，仅需向调用方汇报。
- 工作量不足以支撑独立上下文窗口的小型操作。

### 3. 自我进化循环 (Self-Improvement Loop)
- 在用户进行任何纠正后：在 `tasks/lessons.md` 中更新该模式/教训。
- 为自己编写规则，防止重复犯错。
- 严格迭代这些教训，直到错误率下降。
- 在每个项目会话开始时，审阅相关的教训记录。

### 4. 完成前验证 (Verification Before Done)
- 在证明方案有效之前，严禁将任务标记为已完成。
- 必要时，对比主分支与修改后的行为差异。
- 问自己："资深工程师（Staff Engineer）会批准这个改动吗？"
- 运行测试、检查日志，并演示其正确性。

### 5. 追求优雅（平衡取舍）(Demand Elegance)
- 对于非琐碎的改动：停下来思考"是否有更优雅的实现方式？"
- 如果修复方式感觉很"脏"（Hacky）：基于现有认知，重新实现更优雅的方案。
- 简单的修复则跳过此步——避免过度设计。
- 在展示成果前，先自我挑战/审视工作。

### 6. 自主 Bug 修复 (Autonomous Bug Fixing)
- 收到 Bug 报告后：直接修复，不要请求"手把手"指导。
- 定位日志、错误、失败的测试——然后解决它们。
- 尽量做到让用户零上下文切换（不打扰用户）。
- 自主修复失败的 CI 测试，无需指令。

## 任务管理 (Task Management)

1. **计划先行**：在 `tasks/todo.md` 中编写带有复选框的任务清单；启用 Agent Team 时，同步在 `~/.Codex/tasks/{团队名}/` 下维护带依赖关系的共享任务列表。
2. **验证计划**：在开始实施前，先与用户确认方案，包括团队结构与分工。
3. **跟踪进度**：随时标记已完成的项目；依赖任务在前置项完成后自动解阻塞。
4. **解释变更**：在每一步提供高层级的逻辑摘要。
5. **记录结果**：在 `tasks/todo.md` 中添加评审（Review）章节。
6. **沉淀教训**：被纠错后，及时更新 `tasks/lessons.md`。

## 核心原则 (Core Principles)

- **简洁至上**：让每一次改动尽可能简单。对代码的影响降到最低。
- **拒绝懒惰**：挖掘根本原因。杜绝临时补丁。坚持高级开发人员的标准。
- **最小化影响**：改动应仅限于必要部分。严防引入新 Bug。
- **未经指定不变更**：除非用户明确要求，不得改变其他界面、文案、布局密度、工具栏可见性、默认值或交互方式。
- **上下文自足**：创建 Agent Team 时，每位 Teammate 的启动指令必须自包含——不依赖主会话历史，不假设 Teammates 已知任何背景信息。



This file provides guidance to Codex (Codex.ai/code) when working with code in this repository.

## 项目概述

SmartVal 是基于 Next.js 16 App Router 的房地产估价管理系统。支持多租户、多估价方法（比较法/成本法/收益法等）、FortuneSheet 在线工作簿、Word 模板报告生成。

## 技术栈

- Next.js 16 (App Router, Turbopack)
- TypeScript, Tailwind CSS, shadcn/ui
- Zustand (状态管理, persist to localStorage)
- SQLite (better-sqlite3, WAL 模式) — 所有持久化数据
- FortuneSheet (在线电子表格)
- TipTap (富文本编辑器, 报告页)
- docx (服务端 Word 生成), mammoth (docx→HTML)
- bcryptjs (密码哈希), HMAC (会话签名)

## 关键目录结构

```
src/
├── lib/
│   ├── db/
│   │   ├── index.ts          # SQLite 单例连接 (WAL, FK, busy_timeout=5000)
│   │   ├── schema.ts         # 10 张表的 CREATE TABLE IF NOT EXISTS
│   │   └── migrate-json.ts   # 一次性 JSON→SQLite 迁移脚本
│   ├── auth/
│   │   ├── store.ts          # 用户/会话 CRUD (SQLite prepared statements)
│   │   ├── session.ts        # Token 生成, HMAC 签名, Cookie, verifySession
│   │   ├── rate-limiter.ts   # 速率限制+登录锁定 (SQLite 持久化)
│   │   ├── password.ts       # bcryptjs hash/verify
│   │   ├── validators.ts     # 用户名/密码校验规则
│   │   └── with-auth.ts      # withAuth() HOF
│   ├── repositories/
│   │   ├── tenant-repo.ts    # 租户 CRUD
│   │   ├── project-repo.ts   # 项目 CRUD (ServerProject = SharedProject)
│   │   └── sheet-repo.ts     # 工作簿 sheet CRUD (UPSERT)
│   ├── api-client.ts         # 统一前端 fetch 封装 (apiGet/Post/Patch/Delete)
│   ├── workspace-tabs.ts     # 底部工作台 Tab 配置 (routeSlug → methodKey 映射)
│   ├── snapshot-store.ts     # 报告快照 (SQLite)
│   ├── audit-logger.ts       # 审计日志 (SQLite)
│   ├── template-engine.ts    # Word 模板处理 + 导出 (调用服务端 API)
│   └── report-template.ts    # 默认 HTML 报告模板生成器
├── components/
│   └── workspace/
│       ├── project-workspace-tab-bar.tsx  # 底部工作台 Tab 栏组件
│       └── sheet-data-panel.tsx           # 报告页右侧工作表数据预览面板
├── types/
│   ├── shared.ts             # SharedProject — 前后端共享的数据库结构
│   └── index.ts              # Project extends SharedProject + 前端专属字段
├── store/index.ts            # Zustand store (项目/工作簿/估价操作)
├── middleware.ts             # Edge Runtime HMAC Cookie 验证
└── app/
    ├── api/                  # ~21 个 API 路由
    ├── (auth)/               # 登录/注册/忘记密码
    └── (dashboard)/
        └── projects/[id]/
            ├── layout.tsx    # 项目级 Layout (flex-col + 底部 Tab 栏)
            └── */page.tsx    # 各子页面 (h-full, 高度由 layout 管理)
```

## 数据库表 (SQLite: data/smartval.db)

tenants, users, sessions, projects, sheets, snapshots, audit_logs, word_templates, rate_limits, login_failures

## 近期架构变更 (2025-02 批次)

### 已完成

1. **JSON→SQLite 迁移** (`0b066f8`)
   - 所有 JSON 文件存储替换为 SQLite (better-sqlite3)
   - 二进制文件 (.docx/.xlsx) 保留磁盘
   - `npm run migrate:json` 可导入旧数据
   - next.config.ts 添加 `serverExternalPackages: ['better-sqlite3']`

2. **安全头 + SESSION_SECRET** (`4ffc8d7`)
   - next.config.ts 添加 CSP, HSTS, X-Frame-Options 等 7 个安全头
   - SESSION_SECRET 不再有硬编码默认值，未设置则抛错
   - .env.local 必须包含 SESSION_SECRET

3. **统一 API 客户端** (`c154d55`)
   - `src/lib/api-client.ts`: apiGet/apiPost/apiPatch/apiDelete/apiPostForm
   - 返回 `ApiResult<T> = { ok, data } | { ok, error }`
   - 401 自动跳转 /login
   - 替换了 12+ 文件中的散落 fetch 调用
   - 保留的原始 fetch: login/register 页面, blob 下载, PUT 请求

4. **速率限制持久化** (`5b559d1`)
   - rate-limiter.ts 从内存 Map 改为 SQLite
   - 重启后锁定状态保持

5. **统一类型定义** (`235dfe7`)
   - `SharedProject` (types/shared.ts) 为数据库真实结构
   - 前端 `Project extends SharedProject` 添加可选客户端字段
   - `ServerProject` 现为 SharedProject 的类型别名
   - salesCompCases/costItems/conclusion 变为可选，所有访问加了 `?? []` 安全默认

6. **报告导出迁移到服务端** (`ed51ef6`)
   - PDF: 服务端生成带 A4 打印样式的 HTML → 客户端 window.print()
   - Word: 服务端 docx 库生成结构化文档
   - 新增 `html-pdf` 格式端点
   - template-engine 的 exportToWord/exportToPdf 改为调用 API

7. **项目工作台 Tab 栏 + 报告页工作表面板**
   - 新增 `projects/[id]/layout.tsx`，底部固定 40px Tab 栏，所有子页面间保持不销毁
   - `workspace-tabs.ts` 定义 12 个 Tab 映射 (routeSlug → methodKey)
   - `ProjectWorkspaceTabBar` 根据 `project.valuationMethods` 过滤可见 Tab
   - 所有 12 个子页面 `h-[calc(100dvh-56px)]` → `h-full`，高度由 layout 统一管理
   - 报告页右侧面板新增"工作表"Tab，可查看任意估价方法的 FortuneSheet 数据
   - `SheetDataPanel` 以只读 HTML table 展示，单元格点击复制

8. **比较法页面统一化 + status API 修复**
   - 移除比较法页面的工作簿状态检测、空状态警告 UI、下载工具栏
   - 与其他方法页面一致：直接渲染 ValuationWorkbookPage，无数据时回退空白表格
   - `sales-comp/status` API 增加 SQLite sheets 表检查，不再仅依赖磁盘 .xlsx 文件

### 已知待办 / 注意事项

- ~~`src/app/actions/valuation.ts` 已废弃但仍存在~~ → ✅ 已清理 (目录已空)
- middleware.ts 使用 Edge Runtime (Web Crypto)，session.ts 使用 Node crypto — 两套 HMAC 实现
- withAuth() HOF 仅部分路由使用，多数路由仍内联 verifySession()
- ~~无测试框架，无测试文件~~ → ✅ vitest 已配置，7 个测试文件 78 个用例
- ~~FortuneSheet 工作簿 PUT 保存仍用原始 fetch~~ → ✅ apiPut 已添加
- ~~前端 Zustand store 仍有本地 createProject 回退逻辑~~ → ✅ 已清理
- Excel 下载功能待统一设计（已从比较法页面移除，后续作为通用功能实现）
- 暗色模式已完善（Badge/阶段标签/指标卡片等均已添加 dark: 变体）

## 环境变量 (.env.local)

```
SESSION_SECRET=<必填，无默认值>
ADMIN_RESET_SECRET=<管理员密码重置密钥>
```

## 常用命令

```bash
npm run dev          # 开发服务器 (http://localhost:3000)
npm run build        # 生产构建
npm start            # 启动生产服务器
npm run lint         # 运行 ESLint 检查
npm run migrate:json # JSON 数据迁移到 SQLite (一次性迁移脚本)
```
