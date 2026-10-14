# SmartVal

SmartVal is a Next.js 16 real-estate valuation workflow system. Each institution publishes versioned Excel/Word solutions and reusable content. A project binds an exact published solution, works on its own `calculation.xlsx` and `report.docx`, and moves through review, final review, and formal issuance with immutable submission packages.

## Runtime stack

- Next.js 16 App Router, React 19, and TypeScript
- Tailwind CSS and shadcn/ui-style primitives
- Zustand for client-side project caching and UI state
- SQLite through `better-sqlite3` for metadata, workflow, and audit records
- ONLYOFFICE Docs for online `.xlsx` and `.docx` editing
- `xlsx`, `docx`, `docxtemplater`, `pizzip`, and `mammoth` for workbook/report processing
- Vitest for unit, repository, file-contract, and integration tests

FortuneSheet is no longer part of the active runtime. Legacy `sheets`, `snapshots`, and `word_templates` tables remain in the schema for compatibility, but they are not the source of truth for the current workflow.

## Local setup

Install dependencies:

```cmd
npm install
```

Create `.env.local`:

```env
SESSION_SECRET=<required-random-secret>
ADMIN_RESET_SECRET=<admin-reset-secret>
NEXT_PUBLIC_ONLYOFFICE_DOCS_URL=http://localhost:18080
ONLYOFFICE_PUBLIC_APP_URL=http://host.docker.internal:3000
ONLYOFFICE_CALLBACK_SECRET=<separate-random-secret>
```

`ONLYOFFICE_PUBLIC_APP_URL` is the URL that the document server uses to download project files and send save callbacks. For a local Docker Desktop document server, use `host.docker.internal`, not the container's `localhost`. `ONLYOFFICE_CALLBACK_SECRET` falls back to `SESSION_SECRET`, but a separate production secret is recommended.

Start ONLYOFFICE Docs for the current custom callback-token integration:

```cmd
docker run -d --name smartval-onlyoffice -p 18080:80 --restart=unless-stopped -e JWT_ENABLED=false -e ALLOW_PRIVATE_IP_ADDRESS=true onlyoffice/documentserver
```

Start SmartVal:

```cmd
npm.cmd run dev
```

Open `http://localhost:3000`. See `docs/LOCAL_ONLYOFFICE_RUNBOOK.md` for the full local acceptance procedure.

## Institution assets

### Solutions

`/admin/templates` manages institution solution versions. A publishable solution contains:

- a standard `.xlsx` calculation template;
- a `.docx` report structure template;
- the extracted `_SmartVal` scalar/block contract and preflight result;
- immutable file descriptors, hashes, and a version number.

Publishing validates both ZIP-based file formats, runs workbook preflight, and checks that required Word block placeholders exist. Published versions are immutable; changes require a new version.

### Content

`/admin/content` manages versioned fixed, regional, market, method, and policy text. Projects bind exact published content version IDs. Later institution edits do not rewrite an existing project or historical submission package.

Managers and administrators can manage institution assets. Reviewers have read access to the institution libraries.

Every solution and content version is owned by the authenticated session's `tenant_id`; clients cannot choose or override that institution identifier. The current model is one institution per user/session with strict cross-tenant isolation. A platform-level institution directory, cross-institution administrator, institution switching, and group/subsidiary hierarchy are not part of the current runtime.

## Project documents

Creating a project selects a published institution solution. Binding copies that exact version into a tenant/project directory:

```text
data/documents/{tenantId}/{projectId}/
  calculation.xlsx
  report.docx
  solution-source.json
  Versions/
  Generated/ReportDrafts/
  Submissions/
```

- `calculation.xlsx` is the project's calculation source of truth and opens in ONLYOFFICE Spreadsheet.
- `report.docx` is the project's editable main report and opens in ONLYOFFICE Document Editor.
- Saves preserve prior document versions where applicable.
- Rebinding never mutates the published institution source files.
- A report draft can be composed under `Generated/ReportDrafts` from current workbook extraction plus selected content, then explicitly adopted. Adoption backs up the previous main report.

The project workspace has four routes: `/basic-info`, `/calculation`, `/report`, and `/review`.

## Workbook contract

The first release supports standard `.xlsx` workbooks. The `_SmartVal` sheet defines stable semantic keys for scalar results and report blocks. Blocks can reference named ranges or explicit sheet ranges. Preflight rejects missing required values/ranges, duplicate keys, invalid workbooks, VBA, and external workbook links/formulas.

SheetJS extracts stored/cached cell values; ONLYOFFICE is responsible for recalculating formulas before those values are saved. The real institution workbook remains an external acceptance gate: automated tests use a valid generated `.xlsx`, but an institution must still verify its own formulas, formatting, named ranges, printing, and recalculation behavior in the deployed ONLYOFFICE version.

## Review and issuance

The runtime workflow is:

```text
working / returned / invalidated
  -> submit review
review pending
  -> approve or return
working / final returned
  -> submit final review
final review pending
  -> approve or return
approved
  -> issue
issued
```

Rules enforced by the server:

- Valuers operate their own projects and submit review/final-review packages.
- Reviewers can review the tenant's review-stage packages; managers and administrators can also review.
- Only managers and administrators can perform final approval, issuance, or invalidation.
- Open review issues block approval.
- Final review requires a valid approved review package.
- Approval is bound to exact `calculation.xlsx` and `report.docx` hashes. A later save invalidates approval.
- Issuance requires the current hashes to match the approved final-review package.

Every review submission, final-review submission, and issuance creates an immutable directory:

```text
data/documents/{tenantId}/{projectId}/Submissions/{submissionId}/
  calculation.xlsx
  report.docx
  extraction.json
  preflight.json
  content.json
  review.json
  manifest.json
```

The SQLite record stores stage/status, sequence, actor/role, solution and content version IDs, current hashes, predecessor hashes, package path, extraction, preflight, and review metadata. An issuance package records the approved final-review package ID, approver, approval time, and approved hashes in both `review.json` and database metadata. `manifest.json` records hashes and sizes for every packaged payload. Workflow events and review issues remain tied to the relevant package.

## Persistence

The default database is `data/smartval.db`. Current workflow tables are:

- `tenants`, `users`, `sessions`, and `projects`;
- `solution_versions` and `content_versions`;
- `project_solution_bindings`, `submission_packages`, `review_issues`, and `workflow_events`;
- `audit_logs`, `rate_limits`, and `login_failures`.

Project document binaries are stored on the local filesystem, not in SQLite.

## Verification

Run the current automated checks from Windows PowerShell or Command Prompt:

```cmd
npm.cmd test -- --run
npm.cmd run lint
npm.cmd run build
```

Run only the cross-layer solution-to-issuance regression test:

```cmd
npm.cmd test -- --run src/lib/__tests__/solution-to-issuance.integration.test.ts
```

The automated suite does not replace the external ONLYOFFICE acceptance gate described in `docs/LOCAL_ONLYOFFICE_RUNBOOK.md`.

## Deployment limits

- SmartVal currently requires a separately deployed ONLYOFFICE Docs service.
- The browser must reach `NEXT_PUBLIC_ONLYOFFICE_DOCS_URL`; ONLYOFFICE must reach `ONLYOFFICE_PUBLIC_APP_URL` (or `NEXT_PUBLIC_APP_URL`).
- The current integration uses SmartVal HMAC query tokens for file/callback endpoints and expects ONLYOFFICE built-in JWT to be disabled. Use private networking, TLS, strong secrets, and restricted ingress in production.
- Scoped ONLYOFFICE capability tokens currently have no expiry. File and callback routes re-check actor, tenant, project access, and current edit permission, but token lifetime is still a deployment consideration.
- SQLite plus local document storage is a single-node deployment model. There is no object-store adapter, distributed lock, or multi-instance file coordination.
- Only standard `.xlsx` is supported in the first release; VBA, external workbook links, and third-party Excel plugins are outside the supported contract.
- Real institution workbooks and the target ONLYOFFICE version require manual compatibility acceptance before production rollout.

## Key paths

- `src/lib/repositories/solution-version-repo.ts` - institution solution metadata and versioning
- `src/lib/repositories/content-version-repo.ts` - institution content metadata and versioning
- `src/lib/repositories/project-workflow-repo.ts` - bindings, submissions, review issues, and events
- `src/lib/solution-file-store.ts` - solution assets and project initialization
- `src/lib/xlsx-output-contract.ts` - workbook extraction and preflight
- `src/lib/submission-package-store.ts` - immutable package creation and integrity checks
- `src/app/api/projects/[id]/workflow/actions/route.ts` - workflow transition entry point
- `docs/ARCHITECTURE.md` - current runtime architecture
- `docs/LOCAL_ONLYOFFICE_RUNBOOK.md` - local document-server acceptance
