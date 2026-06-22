# SmartVal Remediation Plan

## Goal

Bring SmartVal to a stable, buildable, testable, and maintainable baseline before major new feature work.

## Operating Rules

- Keep changes small and reviewable.
- Do not revert unrelated user work.
- Verify every phase before marking it done.
- Record remaining risk instead of hiding it.

## Phase 0 - Baseline And Backup

- [x] Confirm current branch and dirty worktree.
- [x] Record baseline failing checks.
- [x] Create a GitHub backup before editing.
- [x] Create a separate working branch for fixes.

## Phase 1 - Restore Build And Test Gate

- [x] Fix production build failure in `MarketApproachConsole.tsx`.
- [x] Convert `report-tables.test.ts` into real Vitest tests.
- [x] Fix test database fixture isolation.
- [x] Verify `npm.cmd test -- --run`.
- [x] Verify `npm.cmd run build`.

## Phase 2 - Stabilize Lint Gate

- [x] Separate blocking lint errors from migration warnings.
- [x] Keep correctness rules blocking.
- [x] Downgrade gradual migration debt to warnings:
  - [x] broad `any` typing
  - [x] CommonJS usage in scripts/runtime compatibility code
  - [x] React Compiler migration suggestions
  - [x] unescaped text and design-token migration warnings
- [x] Fix the conditional hook call in project layout.
- [x] Verify `npm.cmd run lint`.

## Phase 3 - Data Integrity And Authorization Hardening

- [x] Audit API routes for auth coverage.
- [x] Add project ownership checks to project audit-log route.
- [x] Add project ownership check to market report generation route.
- [x] Add project ownership check to snapshot export route.
- [x] Make project deletion transactional.
- [x] Delete related `sheets` and project `snapshots` when a project is deleted.
- [x] Add repository test coverage for related data cleanup.
- [x] Verify `npm.cmd test -- --run`.
- [x] Verify `npm.cmd run build`.

## Phase 4 - State Management Cleanup

- [x] Treat server data as the source of truth for projects.
- [x] Keep Zustand as local cache/UI state.
- [x] Patch project-level updates back to the API from store actions:
  - [x] basic project fields
  - [x] valuation methods
  - [x] sheet anchors
  - [x] custom fields
  - [x] extracted metrics
  - [x] conclusion data
  - [x] basic info
  - [x] report content
  - [x] report generation status
  - [x] template selection
- [x] Log server sync failures without dropping local state.
- [x] Verify `npm.cmd test -- --run`.
- [x] Verify `npm.cmd run build`.

## Phase 5 - Documentation Refresh

- [x] Replace default README with project-specific documentation.
- [x] Document architecture overview.
- [x] Document data model.
- [x] Document auth/session model.
- [x] Document main workflows.
- [x] Document environment variables.
- [x] Document development commands.
- [x] Document verification checklist.
- [x] Add current technical debt list.
- [x] Mark stale audit material from README.

## Phase 6 - Product Polish And Follow-Up

- [x] Defer large product/UI polish until engineering gates are stable.
- [x] Capture remaining follow-up work below.

## Phase 7 - Incremental Hardening

- [x] Migrate Next.js `middleware.ts` to the `proxy.ts` convention.
- [x] Clean unreadable auth-proxy comments while preserving behavior.
- [x] Add tenant metadata to `word_templates`.
- [x] Scope Word template list, detail, delete, migration, and market-report usage by tenant.
- [x] Preserve legacy templates with `tenant_id IS NULL` during migration.
- [x] Restore real metadata deletion in the Word template delete route.
- [x] Add schema tests for Word template tenant filtering.
- [x] Verify `npm.cmd test -- --run`.
- [x] Verify `npm.cmd run lint -- --quiet`.
- [x] Verify `npm.cmd run build`.

## Remaining Follow-Up Work

- Decide whether legacy `tenant_id IS NULL` Word templates should remain globally visible or be reassigned per tenant.
- Reduce lint warnings gradually, especially design-token color warnings.
- Replace broad `any` types in shared repositories and API boundaries.
- Add route-level tests for snapshot export and project audit-log authorization.
- Add a retry queue or visible failure state for failed optimistic project syncs.
- Clean up legacy valuation fields after compatibility requirements are clear.

## Review

### Phase 0

- Backup branch created and pushed: `codex-use-before-backup` equivalent remote branch `codex使用前备份`.
- Backup commit: `9d99026`.
- Working branch: `codex/phase1-build-test-fix`.

### Phase 1

- Fixed dynamic select option typing in `MarketApproachConsole.tsx`.
- Converted report table smoke output into real tests.
- Added tenant/user fixtures to repository tests.
- Verification passed:
  - `npm.cmd test -- --run`
  - `npm.cmd run build`

### Phase 2

- Lint now exits successfully.
- Remaining lint debt is intentionally warning-level.
- Verification passed:
  - `npm.cmd run lint`
  - `npm.cmd test -- --run`
  - `npm.cmd run build`

### Phase 3

- Project deletion now clears related sheets and snapshots in a transaction.
- Snapshot export, market report generation, and project audit logs now verify project ownership.
- Verification passed:
  - `npm.cmd test -- --run`
  - `npm.cmd run build`

### Phase 4

- Project-level Zustand actions now patch server state.
- Failed syncs are logged and local state is retained.
- Verification passed:
  - `npm.cmd test -- --run`
  - `npm.cmd run build`

### Phase 5

- README now describes the real project instead of the default Next.js starter.
- README documents current technical debt and verification commands.

### Phase 7

- Next.js proxy convention replaces the deprecated middleware file.
- Word templates are tenant-scoped for new uploads and tenant-filtered for reads/deletes/report generation.
- Legacy null-tenant templates remain visible until a product decision is made.
- Verification passed:
  - `npm.cmd test -- --run` (9 files, 84 tests)
  - `npm.cmd run lint -- --quiet`
  - `npm.cmd run build`
