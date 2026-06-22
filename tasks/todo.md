# SmartVal Remediation Plan

## Goal

Bring SmartVal from an active refactor state to a stable, buildable, testable, and maintainable product baseline before adding major new features.

## Operating Rules

- Confirm each phase before implementation.
- Keep changes small and reviewable.
- Do not revert unrelated user changes.
- Verify every phase with the stated commands before marking it done.
- Add a short Review section after each completed phase.

## Phase 0 - Baseline And Safety Check

- [ ] Confirm current branch, dirty files, and untracked files.
- [ ] Record current failing checks:
  - [ ] `npm.cmd run build`
  - [ ] `npm.cmd test -- --run`
  - [ ] `npm.cmd run lint`
- [ ] Identify which changes are already user work and avoid overwriting them.
- [ ] Decide whether to work on the current branch or create a `codex/...` branch.

## Phase 1 - Restore Build And Test Gate

- [ ] Fix production build failure in `src/components/sales-comp/MarketApproachConsole.tsx`.
- [ ] Convert `src/lib/__tests__/report-tables.test.ts` from a console smoke script into real Vitest tests, or move it outside `__tests__`.
- [ ] Re-run:
  - [ ] `npm.cmd run build`
  - [ ] `npm.cmd test -- --run`
- [ ] Review: document changed files, remaining risks, and verification output.

## Phase 2 - Stabilize Lint Gate

- [ ] Separate real lint errors from gradual design-token warnings.
- [ ] Fix blocking TypeScript/ESLint errors:
  - [ ] no-explicit-any in high-value shared modules.
  - [ ] CommonJS `require()` in runtime code.
  - [ ] React hook rule violations.
  - [ ] unused variables in tests and components.
- [ ] Decide whether scripts should be ignored by ESLint or converted to ESM.
- [ ] Re-run `npm.cmd run lint`.
- [ ] Review: record remaining warnings and whether they are accepted technical debt.

## Phase 3 - Data Integrity And Authorization Hardening

- [ ] Audit all API routes for `withAuth()` or equivalent session checks.
- [ ] Verify project ownership checks before every project-scoped read/write/export.
- [ ] Add transactional cleanup for project deletion:
  - [ ] `projects`
  - [ ] `sheets`
  - [ ] project-scoped `snapshots` if applicable
  - [ ] related filesystem artifacts if still used
- [ ] Add tenant/user context to snapshot access or enforce ownership through project lookup.
- [ ] Add tests for cross-user and cross-tenant access denial.
- [ ] Re-run build and tests.
- [ ] Review: summarize authorization guarantees and remaining open decisions.

## Phase 4 - State Management Cleanup

- [ ] Define the source of truth for each data type:
  - [ ] projects
  - [ ] sheets
  - [ ] report content
  - [ ] snapshots
  - [ ] templates
  - [ ] UI-only state
- [ ] Reduce Zustand to UI/cache state where possible.
- [ ] Ensure local optimistic updates have a clear server sync path.
- [ ] Add failure handling for failed project or sheet saves.
- [ ] Add tests or targeted manual verification for refresh/reload behavior.
- [ ] Review: document state ownership and save/reload behavior.

## Phase 5 - Documentation Refresh

- [ ] Replace the default README with project-specific instructions.
- [ ] Document:
  - [ ] architecture overview
  - [ ] data model
  - [ ] auth/session model
  - [ ] main workflows
  - [ ] environment variables
  - [ ] development commands
  - [ ] verification checklist
- [ ] Update or archive stale audit documents.
- [ ] Add a current technical-debt list.
- [ ] Review: make sure a new developer can run and understand the project.

## Phase 6 - Product Polish And Feature Work

- [ ] Prioritize user-facing flows after engineering gates are green:
  - [ ] project list and search
  - [ ] project workspace navigation
  - [ ] valuation workbook save/export
  - [ ] report editing and export
  - [ ] template management
  - [ ] admin/user management
- [ ] Add visual/manual QA checklist for core screens.
- [ ] Only start larger features after build/test are green.
- [ ] Review: record shipped product improvements and follow-up risks.

## Agent Team Plan

Use a full Agent Team only when implementation splits into independent tracks that can safely run in parallel.

Suggested future team structure:

- Build/Test Teammate: build errors, failing tests, test isolation.
- Security/Data Teammate: API authorization, tenant/user isolation, deletion cleanup.
- Frontend Teammate: UI lint/design token cleanup and workspace polish.

For the immediate first implementation pass, start without a full Agent Team because Phase 1 is narrow and strongly sequential.

## Current Known Failures

- `npm.cmd run build` fails in `src/components/sales-comp/MarketApproachConsole.tsx` around `displayOptions.sort((a, b) => a - b)`.
- `npm.cmd test -- --run` fails because `src/lib/__tests__/report-tables.test.ts` has no Vitest test suite.
- `npm.cmd run lint` reports 125 errors and 754 warnings at the time of planning.

## Review

Pending. Add notes here after each phase is completed.
