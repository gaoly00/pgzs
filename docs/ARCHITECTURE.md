# SmartVal runtime architecture

Date: 2026-07-19
Scope: current institution solution, project document, review, and issuance runtime

Historical decisions remain in the ADR files. This document describes the code that runs now.

## 1. System boundaries

```text
Browser
  -> Next.js App Router pages and APIs
      -> SQLite metadata/workflow/audit records
      -> local solution and project document storage
      -> ONLYOFFICE Docs configuration, file download, and save callbacks

ONLYOFFICE Docs
  -> reads project calculation.xlsx/report.docx from SmartVal file APIs
  -> posts save callbacks to SmartVal
```

SmartVal owns authorization, version metadata, workflow transitions, package integrity, and the canonical project files. ONLYOFFICE is the interactive editor and save transport; it is not the workflow source of truth.

## 2. Institution versions

Institution solutions are stored in `solution_versions`. Each published version pins:

- one validated Excel descriptor;
- one validated Word descriptor;
- the `_SmartVal` extraction contract;
- workbook preflight results;
- creator/publisher metadata and immutable version identity.

Institution content is stored in `content_versions` with category and optional region, property type, and effective-date filters. Published solution and content versions cannot be edited in place.

Binary solution assets live under:

```text
data/solutions/{tenantId}/{solutionVersionId}/
  draft/
  published/
    calculation.xlsx
    report-template.docx
```

`solution-file-store.ts` validates ZIP structure and hashes on every relevant read. Publication runs `xlsx-output-contract.ts` preflight and verifies Word block placeholders before promoting files.

## 3. Project initialization

A project binds a published solution plus zero or more published content versions in `project_solution_bindings`. First binding initializes isolated project files:

```text
data/documents/{tenantId}/{projectId}/
  calculation.xlsx
  report.docx
  solution-source.json
  Versions/
  Generated/ReportDrafts/
  Submissions/
```

The two Office documents are project-owned copies. Published institution assets remain unchanged. Binding is frozen after the first formal submission package.

The active project UI is limited to basic information, calculation, report, and review routes. The former method-specific FortuneSheet pages and active `sheets`/snapshot report flow have been retired. Compatibility tables can remain in SQLite without participating in the runtime.

## 4. Calculation contract

`calculation.xlsx` is the calculation source of truth. The `_SmartVal` sheet declares scalar and block outputs using semantic keys rather than hard-coded application cell addresses.

`preflightWorkbook()`:

1. validates a standard `.xlsx` ZIP;
2. rejects VBA and external workbook links/formulas;
3. parses the `_SmartVal` contract;
4. resolves named ranges or explicit block ranges;
5. reports missing/duplicate/invalid required outputs;
6. returns extraction and preflight objects used by report composition and packages.

## 5. Report lifecycle

`report.docx` is the editable main report. The solution Word file supplies structure and formatting. Current workbook extraction and selected institution content can be composed into a separate draft. A user must explicitly adopt a draft; adoption backs up the previous main report first.

There is no automatic overwrite of an edited main report. Generated candidates live under `Generated/ReportDrafts`, remain separate from `report.docx`, and enter the main-report lifecycle only through explicit adoption.

## 6. ONLYOFFICE integration

Separate config/file/callback routes exist for Excel and Word:

```text
GET  /api/projects/{id}/onlyoffice/calculation/config
GET  /api/projects/{id}/onlyoffice/calculation/file
POST /api/projects/{id}/onlyoffice/calculation/callback

GET  /api/projects/{id}/onlyoffice/config
GET  /api/projects/{id}/onlyoffice/file
POST /api/projects/{id}/onlyoffice/callback
```

The config route returns the editor mode and SmartVal file/callback URLs. SmartVal signs scoped HMAC query tokens containing project, document type, tenant, and actor context. Callback statuses 2 and 6 download the latest document and persist it locally.

Editing rules derive from project state and role:

- operators can edit project documents only in mutable workflow states;
- calculation is view-only during review and after approval/issuance;
- reviewers can use Word review/comment features during the applicable pending stage;
- final review and issuance powers belong to manager/admin roles.

If a permitted callback races with approval and changes either canonical file after that approval, `workflow-file-invalidation.ts` moves the workflow to `invalidated`. Historical package files and metadata remain preserved; explicit workflow invalidation updates the targeted package status.

## 7. Review state machine

```text
working | review_returned | invalidated
  --submit_review--> review_pending

review_pending
  --approve--> working
  --return--> review_returned

working (with matching approved review) | final_returned
  --submit_final--> final_pending

final_pending
  --approve--> approved
  --return--> final_returned

approved
  --issue with matching final hashes--> issued

approved | issued
  --invalidate--> invalidated
```

`project-workflow-domain.ts` decides allowed transitions. `project-workflow-repo.ts` persists bindings, submissions, issues, and events. Submission/status changes and workflow-state changes use SQLite transactions.

Approvals bind exact calculation/report hashes. Open review issues block approval. Formal issuance requires the current files to match the approved final-review package.

## 8. Immutable packages

Review submission, final-review submission, and issuance each freeze a package under:

```text
data/documents/{tenantId}/{projectId}/Submissions/{submissionId}/
```

Every package contains both Office files, extraction, preflight, selected content, review metadata, and a manifest. The manifest records the stage, solution/content identities, payload sizes, and SHA-256 hashes. Package files are made read-only after atomic directory promotion. `verifyImmutableSubmissionPackage()` detects missing or modified payloads.

The matching `submission_packages` row records sequence, stage/status, actor/role, current hashes, predecessor hashes, package path, and structured metadata. Issuance points back to the approved final-review hashes and records the final package ID, approver, approval time, and approved hashes in `review.json` and database metadata.

## 9. Authorization

All data remains tenant-scoped. Normal project edits are owner-scoped. Workflow read access expands within a tenant for reviewers and managers, while operations remain role-dependent:

- valuer: operate and submit own projects;
- reviewer: tenant review access for the review stage;
- manager/admin: manage institution assets, review, final review, issue, and invalidate.

File routes and callbacks additionally validate project access or a scoped ONLYOFFICE token. Audit records cover privileged and workflow operations.

## 10. Persistence and deployment

SQLite stores metadata and state; Office binaries live on the local filesystem. This is a single-node architecture. Multiple Next.js instances cannot safely share project documents without a shared storage adapter and cross-instance coordination.

Required network paths:

- browser -> SmartVal;
- browser -> `NEXT_PUBLIC_ONLYOFFICE_DOCS_URL`;
- ONLYOFFICE Docs -> `ONLYOFFICE_PUBLIC_APP_URL` (or `NEXT_PUBLIC_APP_URL`).

The current integration uses SmartVal HMAC URL tokens rather than ONLYOFFICE built-in JWT config signing, so local/current deployment starts Document Server with `JWT_ENABLED=false`. These scoped capability tokens have no expiry, although every file/callback request re-checks actor, tenant, project access, and current edit permission. Production requires TLS, private/restricted network access, strong secrets, persistent volumes, backups, and explicit institution workbook compatibility acceptance.

## 11. Verification boundary

Automated tests cover domain transitions, repositories, tenant access, file contracts, package integrity, report composition, token handling, and a full solution-to-issuance integration path using generated valid Office files.

They do not prove compatibility with an institution's real formulas, formatting, print setup, or a particular ONLYOFFICE release. SheetJS reads cached formula values, so the deployed ONLYOFFICE version must correctly recalculate and save the real workbook. VBA and external links are rejected; real `.xlsx` and browser/callback acceptance remain an external release gate.
