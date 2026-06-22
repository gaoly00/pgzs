# SmartVal

SmartVal is a Next.js 16 App Router application for real-estate valuation management. It supports multi-user project management, valuation workbooks, report snapshots, Word template export, audit logs, and role-based administration.

## Tech Stack

- Next.js 16 App Router with Turbopack
- React 19 and TypeScript
- Tailwind CSS and shadcn/ui-style primitives
- Zustand for client cache and UI state
- SQLite through `better-sqlite3`
- FortuneSheet for valuation workbooks
- TipTap for report editing
- `docx`, `docxtemplater`, `pizzip`, and `mammoth` for Word/report flows
- Vitest for unit and repository tests

## Local Setup

Create `.env.local`:

```bash
SESSION_SECRET=<required random secret>
ADMIN_RESET_SECRET=<admin reset secret>
```

Install dependencies:

```bash
npm install
```

Run the development server:

```bash
npm run dev
```

Open `http://localhost:3000`.

## Verification

Use the Windows-safe commands below in this workspace:

```bash
npm.cmd run lint
npm.cmd test -- --run
npm.cmd run build
```

Current baseline:

- `npm.cmd run lint` passes with warnings.
- `npm.cmd test -- --run` passes 8 test files and 82 tests.
- `npm.cmd run build` passes.
- Next.js currently warns that the `middleware` file convention is deprecated in favor of `proxy`.

## Data Model

Persistent data is stored in `data/smartval.db`.

Main tables:

- `tenants`
- `users`
- `sessions`
- `projects`
- `sheets`
- `snapshots`
- `audit_logs`
- `word_templates`
- `rate_limits`
- `login_failures`

The project repository enforces `tenant_id + user_id + project_id` checks for project reads, updates, and deletes. Project deletion also removes related sheets and snapshots.

## Auth And Authorization

Session cookies use a random token plus HMAC signature. Only the token hash is stored in SQLite.

Important files:

- `src/lib/auth/session.ts`
- `src/lib/auth/hmac.ts`
- `src/lib/auth/store.ts`
- `src/lib/auth/with-auth.ts`
- `src/middleware.ts`

Most API routes use `withAuth()`. Project-scoped APIs must also verify project ownership through `getProject(session.tenantId, projectId, session.userId)` before reading, writing, or exporting project data.

## Key Workflows

### Projects

Projects are created and loaded through `/api/projects`. The client store keeps a local cache, while the server remains the source of truth.

### Workbooks

Valuation workbook data is stored in the `sheets` table by `tenant_id`, `project_id`, and `method`.

Main files:

- `src/components/excel/ValuationWorkbookPage.tsx`
- `src/lib/repositories/sheet-repo.ts`
- `src/app/api/projects/[id]/sheets/[method]/route.ts`

### Reports

Report content is stored on the project record. Report snapshots are stored in SQLite and export routes verify current project ownership before rendering files.

Main files:

- `src/app/(dashboard)/projects/[id]/report/page.tsx`
- `src/lib/snapshot-store.ts`
- `src/app/api/projects/[id]/report/snapshot/route.ts`
- `src/app/api/reports/[snapshotId]/export/route.ts`

### Templates

Word template metadata is stored in SQLite and template files live under `data/templates/word`. Sales comparison workbook templates currently use a shared file under `data/templates`.

## Client State

Zustand stores:

- current user id
- project cache loaded from the API
- temporary workbook/report UI state

Project-level changes such as basic info, valuation methods, anchors, extracted metrics, conclusion, report content, and template selection are patched back to the server.

## Current Technical Debt

- Full tenant isolation for template files is not complete.
- `middleware.ts` should be migrated to the Next.js 16 `proxy` convention.
- Lint still reports many warnings, mainly design-token color usage and gradual TypeScript typing debt.
- Some legacy valuation fields remain for backward compatibility.
- Several older Chinese comments display poorly in PowerShell output because of encoding history.

## Useful Paths

- `tasks/todo.md` - active remediation plan and review notes
- `src/lib/db/schema.ts` - SQLite schema and incremental migrations
- `src/lib/repositories/project-repo.ts` - project persistence and isolation
- `src/store/index.ts` - client cache and server sync actions
- `docs/audit-report-2026-02-24.md` - historical audit report, partially stale after the SQLite migration
