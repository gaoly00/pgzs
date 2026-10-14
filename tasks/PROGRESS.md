# Review Authorization Alignment

- Goal: align departmental review, institution-wide final review, assignment authority, and regression tests.
- Order: establish baseline; centralize authorization and eligible-assignee rules; update tests; run regression gates.
- Maximum risk: existing tests share SQLite state, which can mask authorization failures or create false failures.
- Baseline: five failures were reproduced; one was a missing test parameter, two were superseded commercial-view expectations, and two exposed incomplete review access assumptions.
- Implemented: shared read scope now grants departmental reviewers their own and descendant departments, final reviewers institution-wide read access, and preserves assignee-only review decisions.
- Implemented: review candidate lists and server-side assignment validation now share the project department scope; final-review candidates remain institution-wide.
- Verified: the authorization acceptance test proves descendant visibility, sibling denial, final-review institution scope, assignee-only decisions, cross-tenant denial, and no automatic commercial access for final reviewers.
- Verified: single-thread and default-parallel full suites both passed 63 files / 283 tests. TypeScript passed with `npx.cmd tsc --noEmit`; lint passed with 0 errors (255 existing warnings), and text encoding passed.

## Comprehensive Audit (2026-09-06)

- Goal: produce a read-only, evidence-backed security and technical audit; no business code or dependencies will be changed.
- Order: baseline commands; authorization/tenant review; file and external-service review; data integrity, runtime, and supply-chain review; consolidate P0-P3 findings.
- Maximum risk: the worktree contains extensive uncommitted changes, so all findings must name the current file and line evidence and must not assume committed code is authoritative.
- Baseline verified: 63 test files / 283 tests passed; TypeScript passed; encoding passed; lint passed with 0 errors and 255 warnings; production build passed.
- Completed: source review covered authentication/authorization/tenant isolation, file and external-service boundaries, workflow/data integrity, runtime configuration, dependency advisories, and test gaps.
- Deliverable: `tasks/comprehensive-audit.md` records 6 P1, 9 P2, and 3 P3 findings, positive controls, verification cases, and deployment limits. No business source, dependency, database, or test file was modified.
