# CLAUDE.md

Guidance for Claude Code when working in this repository. `README.md` and
`docs/ARCHITECTURE.md` are the current runtime references; ADR files are
historical decisions and should not be rewritten as current implementation.

## Working Rules

- State assumptions before coding. If requirements have materially different
  interpretations, stop and ask rather than choosing silently.
- Use a written plan for non-trivial work (three or more steps or an
  architectural decision), including verification steps.
- Keep changes surgical. Do not refactor, reformat, remove, or revert unrelated
  code. Existing dirty-worktree changes belong to the user.
- Prefer the smallest implementation that satisfies the requested behavior.
  Do not add speculative configuration, abstractions, or product capability.
- For bugs, reproduce the failure with a focused test when practical, fix the
  root cause, and run checks proportional to the affected boundary.
- Do not declare completion without evidence from tests, lint, type checks,
  build output, or a documented external acceptance gate.
- After the user corrects a recurring behavior, record the lesson in
  `tasks/lessons.md`.
- Use an agent team only when at least two substantial, independent workstreams
  can run in parallel and need coordination. Give every teammate self-contained
  project context, scope, relevant paths, and interface contracts.

## Product

SmartVal is a multi-tenant real-estate valuation workflow system built with
Next.js 16 App Router. Institutions publish versioned Excel/Word solutions and
versioned report content. Each project binds exact published versions, edits its
own Office files, and proceeds through review, final review, and formal issuance.

Do not infer current behavior from inactive compatibility code or dependencies.
The Office-file workflow described below is the source of truth.

## Runtime Stack

- Next.js 16, React 19, TypeScript, Tailwind CSS, and shadcn/ui primitives
- Zustand for client project caching and UI state
- SQLite through `better-sqlite3` (WAL, foreign keys, busy timeout)
- ONLYOFFICE Docs for online `.xlsx` and `.docx` editing
- `xlsx`, `docx`, `docxtemplater`, `pizzip`, and `mammoth` for Office processing
- Vitest and Testing Library for automated tests
- bcrypt password hashing and HMAC-signed session/capability tokens

## Current User Flows

Institution management:

- `/admin/templates`: versioned solution drafts and published Excel/Word assets
- `/admin/content`: versioned fixed, regional, market, method, and policy content
- Only manager/admin roles mutate institution assets; reviewers can read
  published institution versions.

Project workspace:

- `/projects/[id]/basic-info`
- `/projects/[id]/calculation`
- `/projects/[id]/report`
- `/projects/[id]/review`

A project binding copies the selected solution into:

```text
data/documents/{tenantId}/{projectId}/
  calculation.xlsx
  report.docx
  solution-source.json
  Versions/
  Generated/ReportDrafts/
  Submissions/{submissionId}/
```

`calculation.xlsx` is the calculation source of truth. `_SmartVal` semantic
keys and named/explicit ranges define extracted scalars and report blocks.
`report.docx` is the editable main report. Generated report drafts never
overwrite it automatically and require explicit adoption.

Workflow states are:

```text
working -> review_pending -> working
        -> review_returned
working -> final_pending -> approved -> issued
        -> final_returned
approved/issued -> invalidated
```

Review, final-review, and issuance submissions create immutable packages with
both Office files, extraction, preflight, selected content, review metadata, and
a SHA-256 manifest. Approvals bind exact calculation/report hashes.

## Persistence

The default database is `data/smartval.db`.

Active workflow tables:

- `tenants`, `users`, `sessions`, `projects`
- `solution_versions`, `content_versions`
- `project_solution_bindings`, `submission_packages`, `review_issues`,
  `workflow_events`
- `audit_logs`, `rate_limits`, `login_failures`

Legacy compatibility tables include `sheets`, `snapshots`, and
`word_templates`; do not build new workflow behavior on them.

Office binaries are stored on the local filesystem, not in SQLite. Metadata and
files must remain consistent: stage new files first, update metadata once, roll
back new files on failure, and remove superseded files only after success.

## Key Paths

```text
src/lib/db/index.ts                         SQLite singleton
src/lib/db/schema.ts                        current and compatibility schema
src/lib/repositories/project-repo.ts        tenant/owner project persistence
src/lib/repositories/solution-version-repo.ts
src/lib/repositories/content-version-repo.ts
src/lib/repositories/project-workflow-repo.ts
src/lib/solution-file-store.ts              solution binaries and project copies
src/lib/solution-asset-service.ts            draft asset consistency boundary
src/lib/xlsx-output-contract.ts              extraction and preflight
src/lib/report-draft-composer.ts             editable report draft composition
src/lib/submission-package-store.ts           immutable package integrity
src/lib/onlyoffice-access.ts                  current editor permissions
src/lib/onlyoffice-*-store.ts                 project Office persistence
src/lib/project-workflow-domain.ts            state transition rules
src/types/institution-workflow.ts             shared workflow/version types
src/store/index.ts                            client cache and API synchronization
src/proxy.ts                                  request/session boundary
```

## Security and Deployment Boundaries

- Every repository/API access must derive `tenant_id` from the authenticated
  session; never accept a client-selected tenant identifier.
- Normal project edits remain owner-scoped. Reviewer/manager workflow access is
  explicitly broader only within the same tenant.
- Do not change workflow roles or ONLYOFFICE permissions without explicit scope.
- The browser must reach `NEXT_PUBLIC_ONLYOFFICE_DOCS_URL`; ONLYOFFICE must reach
  `ONLYOFFICE_PUBLIC_APP_URL` (or `NEXT_PUBLIC_APP_URL`).
- The current SmartVal HMAC file/callback integration uses
  `ONLYOFFICE_CALLBACK_SECRET` (falling back to `SESSION_SECRET`) and expects
  Document Server built-in JWT to be disabled.
- SQLite plus local document storage is a single-node deployment model.
- Standard `.xlsx` is supported; VBA, external workbook links, and third-party
  Excel plugins are outside the contract. Real institution workbooks still need
  manual validation in the deployed ONLYOFFICE version.

## Environment

```env
SESSION_SECRET=<required-random-secret>
ADMIN_RESET_SECRET=<admin-reset-secret>
NEXT_PUBLIC_ONLYOFFICE_DOCS_URL=http://localhost:8080
ONLYOFFICE_PUBLIC_APP_URL=http://host.docker.internal:3000
ONLYOFFICE_CALLBACK_SECRET=<separate-random-secret>
```

## Commands

Use Windows-safe commands in this workspace:

```cmd
npm.cmd run dev
npm.cmd test -- --run
npm.cmd run lint
npm.cmd run build
npm.cmd run migrate:json
```

For scoped work, run the smallest relevant test files and ESLint targets first.
The complete test/lint/build gate is still required before a release unless the
task lead explicitly owns that final gate.
