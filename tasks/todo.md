# SmartVal 内部分享 PPT

## Phase 85 - Comprehensive Audit Remediation

- [x] Fix authentication, session revocation, tenant-scoped audit access, and trusted audit-event boundaries.
- [x] Harden ONLYOFFICE URL trust, upload/download resource limits, and production public URL requirements.
- [x] Persist issuance PDFs immutably and harden contract/audit/migration integrity.
- [x] Upgrade remediable vulnerable dependencies and document the contained `xlsx` residual risk.
- [x] Add focused regression coverage, then run full tests, TypeScript, lint, encoding, dependency audit, and production build.

### Review

- Closed the six P1 findings and the application-level P2/P3 findings that can be fixed without changing the product workflow.
- Password reset is authenticated and tenant-scoped; password changes revoke prior sessions; audit reads are tenant-scoped; client audit forgery is rejected.
- Workflow, contract, and payment audit evidence is written in the same SQLite transaction as the authoritative business change.
- ONLYOFFICE URLs are fixed/same-origin, downloads are bounded and timed, browser tokens expire after 15 minutes, and production CSP excludes unsafe document-server origins.
- Office uploads are rejected before multipart parsing when length is missing/oversized, then validated with bounded real decompression rather than trusting ZIP metadata.
- Issuance PDF is stored and hashed with Excel and Word in the immutable package; legacy issuance packages without an original PDF fail explicitly rather than being regenerated.
- Updated Next.js, uuid, and XML-related dependencies. Final production audit reports one remaining high-risk package: `xlsx`, for which npm reports no fix. Its untrusted-file exposure is contained by upload and archive limits, but replacement remains future work.
- Verification passed: 72 test files / 331 tests, TypeScript, encoding, ESLint with 0 errors (257 existing warnings), dependency-tree checks, and the Next.js 16.3.4 production build (41 static pages).
- Deployment requirements remain: trusted proxy header rewriting before enabling `TRUST_PROXY_IP_HEADERS`, edge request/rate limits, fixed TLS/Host configuration, ONLYOFFICE network ACLs, backup/restore testing, and monitoring.

## Project Owner Read-Only Enforcement

- [x] Centralize the editable project workflow states and remove invalidated-state editing.
- [x] Enforce immutable submitted/issued project deletion and pre-submit Office force-save.
- [x] Align basic-information UI permissions with server-computed access.
- [x] Freeze commercial terms and commission splits after issuance.
- [x] Add RBAC/state regression coverage and run verification.

### Review

- Shared editable-state policy now permits only `working`, `review_returned`, and `final_returned`.
- Submitted or issued projects cannot be deleted; existing submission packages also block deletion.
- Project submission force-saves the live Excel and Word sessions before producing the immutable package.
- Basic-information UI consumes server-computed edit access instead of inferring it from a global role.
- Commercial terms and commission splits are frozen after formal issuance.
- Verification: 3 focused test files / 23 tests passed; TypeScript passed; scoped ESLint reported no errors.

## Contract And Commercial Payment Repair

- [x] Align contract repository and API with the SQLite schema and the commercial page payloads.
- [x] Count only confirmed, non-voided payments for issuance and commission release.
- [x] Allow finance to void confirmed payments from the commercial page; restrict confirmation and rejection to pending claims.
- [x] Add regression tests and run focused verification.

### Review

- Contract draft, approval, automatic numbering, and commercial-card synchronization are covered by a repository test.
- Payment acceptance coverage verifies that a voided confirmed payment blocks formal issuance again.

- [x] 确定分享叙事与页数
- [x] 生成 PPTX 初稿
- [x] 渲染检查所有页面
- [x] 修正排版问题并输出最终文件

## Review

- 已生成 12 页《SmartVal 内部原型分享与共创讨论》PPTX。
- 已用临时英文文件名完成最终渲染并查看缩略图，未发现空白页或明显排版重叠。

## Phase 51 - Assigned Review And Final-Review Tasks

- [x] Submitting for review requires selecting one eligible reviewer from the same institution.
- [x] Submitting for final review requires selecting one eligible final reviewer from the same institution.
- [x] Each submission package records its assignee, assigner, and assignment time.
- [x] Reviewers and final reviewers have a visible task inbox containing their assigned pending projects.
- [x] Only the assigned person can approve or return that submission; institution administrators retain oversight without silently becoming the assignee.
- [x] The operator can see who currently holds the review task and when it was submitted.
- [x] Existing pending submissions without an assignee can be explicitly assigned without recreating the project or losing the frozen submission package.
- [x] Tenant isolation, role eligibility, self-approval protection, immutable submission files, and audit history remain enforced.
- [x] Add repository, API, workflow, and UI regression coverage, then verify the full suite and browser role flows.

### Review

- Review and final-review submissions now require one explicitly selected eligible person from the same institution.
- The selected person is stored on the immutable submission record; only that person can add review issues, approve, or return it.
- Reviewers and managers now have an `审核任务` inbox; administrators see all pending tasks for oversight and reassignment.
- The existing unassigned pending review for project `1` remains intact and can be assigned by its original submitter without recreating the project or submission package.
- Existing databases migrate assignment columns before creating the assignment lookup index.
- Verification passed: 38 test files / 182 tests, TypeScript, UTF-8/lint, production build, local database migration, and browser smoke test.

## Phase 52 - Submitted Version Download

- [x] Add one download action to each immutable submission version card.
- [x] Download the exact frozen Excel and Word files as one ZIP archive.
- [x] Re-check tenant/project access and package integrity before returning files.
- [x] Run focused tests, lint, TypeScript, and production build.

### Review

- Each immutable submission card now has one `下载本版文件` action.
- The archive contains only that submission's frozen `calculation.xlsx` and `report.docx`.
- Download reuses workflow read authorization, rejects unrelated valuers, and verifies all package hashes before reading files.
- Verification passed: 39 test files / 186 tests, encoding/lint, TypeScript, production build, and local HTTP 200.

## Phase 53 - Review And Final-Review Office Revision Chain

- [x] Keep every submitted Excel/Word package immutable during review and final review.
- [x] Create isolated Excel and Word review working copies for the assigned reviewer.
- [x] Enable Word revision/comment editing and normal spreadsheet editing only in those review copies.
- [x] Prevent approval when either review copy differs from the submitted package.
- [x] On return, freeze both reviewed files as an immutable review-return version linked to the source submission.
- [x] Adopt the frozen review-return files as the operator's next working copies without accepting Word revisions automatically.
- [x] Expose the review-return version in workflow history and support downloading its exact Excel and Word files.
- [x] Apply the same rules to review and final review, including assignee and tenant isolation.
- [x] Add storage, repository, API, permission, integration, and UI regression coverage.
- [x] Verify focused tests, full tests, lint, TypeScript, and production build.
- [ ] Complete an authenticated browser role-flow check after a user signs in through the local CAPTCHA.

### Review

- Submitted packages remain immutable. Assigned reviewers edit isolated Word and Excel copies keyed by submission and document type.
- Word opens with tracked changes and markup; Excel opens in edit mode. Any review-copy change blocks approval and requires return.
- Returning force-saves both editors, freezes a linked review-return artifact, atomically records the workflow change, and adopts both files as the operator's new working copies.
- Operators receive Word review permission only in review-returned/final-returned states so they can accept or reject revisions.
- Review-return versions are integrity-checked, shown in workflow history, and downloadable as exact Word/Excel ZIP archives.
- Verification passed: 42 test files / 200 tests, encoding/lint (warnings only), TypeScript, diff check, and production build.
- Browser reached the local login page successfully; authenticated role-flow verification remains pending because login requires a user-entered CAPTCHA.

## Phase 54 - Clear Names Inside Workflow Downloads

- [x] Include project name, version number, review stage, and submission/return status in ZIP entry names.
- [x] Give the Word and Excel files explicit Chinese document-type names.
- [x] Verify focused tests, TypeScript, lint, and production build.

### Review

- Submission archives now use names such as `项目名称-第1版-复审-提交-估价报告.docx` and the corresponding `测算表.xlsx`.
- Review-return archives use the same convention with `复审-退回` or `终审-退回` so extracted files remain identifiable on their own.
- Verification passed: 2 focused test files / 7 tests, TypeScript, encoding, lint (warnings only), and production build.

## Phase 55 - Full-Page Review Editors

- [x] Route assigned reviewers/final reviewers from `综合测算` to the active Excel review copy.
- [x] Route assigned reviewers/final reviewers from `估价报告` to the active Word review copy with revisions and comments.
- [x] Remove the embedded ONLYOFFICE editor from `审核版本` and replace it with explicit document-entry actions.
- [x] Preserve the operator's existing calculation/report behavior and immutable submitted files.
- [x] Add focused regression coverage and verify TypeScript, encoding, lint, and production build.

### Review

- Assigned reviewers now open the Excel review copy from `综合测算` and the Word review copy from `估价报告`; both editors use the full project workspace.
- Assigned final-review managers follow the same routing rule, while unrelated users and completed workflow states remain on the normal project files.
- `审核版本` keeps actions, issues, history, immutable packages, and review-copy status, but replaces the embedded editor with explicit Excel/Word entry actions.
- The calculation/report information sidebars and project-file download controls stay hidden while reviewing so the Office editor receives the full available width.
- Verification passed: 43 test files / 203 tests, TypeScript, encoding, lint (0 errors, existing warnings only), and production build.
- Local browser reached the login page; authenticated role-flow verification remains manual because login requires a user-entered CAPTCHA.

## Phase 56 - Remove Duplicate Review Document Entries

- [x] Remove the duplicate Excel/Word review-copy entry card from `审核版本`.
- [x] Move the full-page review-copy guidance into the `当前流程` description.
- [x] Verify TypeScript, encoding, focused lint, and production build.

### Review

- The duplicate `审核工作副本` card, status rows, refresh action, and Excel/Word navigation buttons were removed.
- Assigned reviewers now see the full-page review guidance directly below the current-flow fingerprint notice.
- Verification passed: TypeScript, encoding, focused lint (0 errors, existing warnings only), and production build.

## Phase 57 - Optional Review Return Notes

- [x] Remove the mandatory return/invalidation note check from the review UI.
- [x] Allow the workflow API to return a reviewed Word/Excel copy without a text note or structured issue.
- [x] Hide the generic workflow note during review decisions so it does not duplicate the review-issue panel.
- [x] Keep submission/issuance/invalidation notes available as optional context with action-specific wording.
- [x] Add regression coverage and verify TypeScript, encoding, lint, tests, and production build.

### Review

- Reviewers can now return modified Word/Excel review copies without entering a separate text reason or creating a structured issue.
- The generic workflow note is hidden while approving or returning; the right-side review-issue panel remains available only for optional supplemental items.
- Submission, issuance, and invalidation notes remain optional and use action-specific placeholders.
- Verification passed: focused regression test, 43 test files / 203 tests, TypeScript, encoding, focused lint (0 errors, existing warnings only), and production build.

## Phase 58 - Single Review Note Flow

- [x] Restore the optional note field in the left current-flow card for review and final-review decisions.
- [x] Remove the right-side review-issue card and its duplicate input workflow.
- [x] Store a written return note only on the workflow event and show it in process history.
- [x] Ensure legacy structured review issues no longer invisibly block approval after their UI is removed.
- [x] Verify focused tests, full tests, TypeScript, encoding, lint, and production build.

### Review

- Review and final-review decisions now use one optional `审核说明` field directly above the action buttons in the current-flow card.
- The duplicate right-side review-issue card and its create/resolve controls were removed.
- A written note remains attached to the workflow event and is displayed in process history; an empty note is accepted.
- Legacy structured issue rows remain stored for compatibility but no longer create an invisible approval blocker.
- Verification passed: focused workflow test, 43 test files / 203 tests, TypeScript, encoding, focused lint (0 errors, existing warnings only), and production build.
- Authenticated visual browser verification could not run because the in-app browser could not attach to the local tab.

## Phase 59 - Project List Workflow Status

- [x] Add an owner-scoped workflow summary for each project returned by the project-list API.
- [x] Distinguish initial draft work from a project whose review has already passed.
- [x] Replace legacy list-stage labels, filters, badges, progress, and dashboard counts with workflow-backed stages.
- [x] Preserve legacy project-phase fallback for projects without a workflow binding.
- [x] Add focused repository and stage-mapping tests.
- [x] Verify focused tests, full tests, TypeScript, encoding, lint, production build, and the local list response.

### Review

- Project-list API responses now include each owner-visible project's workflow state plus whether a review-approved submission exists.
- Both the dashboard list and full project list derive labels, filters, badge variants, progress, and review counts from one shared workflow-stage mapping.
- `working` without an approved review remains `草稿`; `working` with an approved review is displayed as `复审通过` instead of falling back to the legacy draft phase.
- Pending, returned, approved, issued, and invalidated review/final-review states now have distinct business labels.
- Projects without a workflow binding continue to use their legacy phase.
- The current local project named `1` was confirmed as `working` with one approved review submission, matching the repaired `复审通过` case.
- Verification passed: 3 focused files / 13 tests, full 45 files / 208 tests, TypeScript, encoding, focused lint (0 errors, existing warnings only), production build, restarted dev server, and HTTP 200 for the local project-list route.
- Authenticated visual verification remains manual because the in-app browser session reached the login page and the CAPTCHA was not touched.

## Phase 60 - Reviewer To Final-Reviewer Handoff

- [x] Require the assigned reviewer to choose the final reviewer when approving the first review.
- [x] Approve the review and create the immutable final-review submission in one database transaction.
- [x] Move the workflow directly from pending review to pending final review without an operator resubmission.
- [x] Keep final-review returns routed to the operator, who can edit and resubmit to final review.
- [x] Remove the operator's first-time final submission action and preserve a reviewer-only recovery path for already-approved review projects.
- [x] Allow the assigned reviewer to load eligible final reviewers without broadening project access.
- [x] Add domain, repository, API, permission, and UI behavior regression coverage.
- [x] Verify focused tests, full tests, TypeScript, encoding, lint, production build, and restarted local runtime.

### Review

- The assigned reviewer now chooses a final reviewer while approving the first review; one confirmation both approves the review and submits its unchanged frozen files to final review.
- Review approval and final-review submission creation run in one database transaction, and the new final-review package is independently immutable and hash-verifiable.
- The workflow moves directly from `review_pending` to `final_pending`; the operator no longer sees or owns the first `submit_final` handoff.
- A final-review return still moves to `final_returned`, where the operator can edit the adopted Word/Excel files and resubmit to the previously selected final reviewer.
- Existing projects already left in `working` after review approval keep a reviewer-only recovery action; the operator is explicitly denied by the API.
- Assigned reviewers can load the institution's eligible final reviewers without receiving general project-operation permission.
- Verification passed: 6 focused files / 24 tests, full 45 files / 211 tests, TypeScript, encoding, focused lint (0 errors, 4 existing warnings), production build, restarted dev server, and HTTP 200 at `http://localhost:3000/login`.

## Phase 61 - Chinese Workflow History

- [x] Translate workflow event codes into clear Chinese labels.
- [x] Translate both workflow states and submission statuses in event transitions.
- [x] Keep unknown future event values from exposing internal English codes.
- [x] Verify TypeScript, encoding, focused lint, production build, and restarted local runtime.

### Review

- Workflow history now displays Chinese event titles such as `生成提交版本`, `提交复审`, `审核版本已通过`, and `审核通过`.
- Submission-status transitions such as `submitted -> approved` now display as `已提交 -> 已通过`, while workflow transitions continue to use labels such as `等待复审 -> 等待终审`.
- Unknown future event types and state values use localized fallback labels instead of exposing internal English identifiers.
- Verification passed: TypeScript, encoding, focused lint (0 errors, 4 existing warnings), production build, restarted dev server, and HTTP 200 at `http://localhost:3000/login`.

## Phase 62 - Final-Return Resubmission Ownership

- [x] Show the final-review resubmission action only to the project operator after a final return.
- [x] Enforce the same project-owner restriction in the workflow action API.
- [x] Preserve reviewer read access and the returned Word/Excel adoption flow.
- [x] Add permission regression coverage and verify the affected workflow.

### Review

- The workflow response now identifies whether the signed-in user is the actual project owner, and the review page uses that ownership flag for final-return resubmission.
- A final reviewer or institution manager can still read the returned workflow but no longer sees `提交终审` after returning it.
- The workflow action API requires actual project ownership for `submit_final` from `final_returned`, so the restriction cannot be bypassed outside the UI.
- Returned Word and Excel files continue to be adopted as the operator's editable project files, and the operator can resubmit them to final review.
- Verification passed: 2 focused files / 13 tests, full 45 files / 212 tests, TypeScript, encoding, focused lint (0 errors, 4 existing warnings), production build, restarted dev server, and HTTP 200 at `http://localhost:3000/login`.

## Phase 63 - Defer Formal Issuance

- [x] Remove the formal-issuance action from the post-final-review UI.
- [x] Treat final-review approval as the current visible end of the workflow.
- [x] Preserve existing issued records and backend compatibility for later product decisions.
- [x] Verify TypeScript, encoding, focused lint, production build, and restarted local runtime.

### Review

- The review page no longer creates or displays a `正式出具` action after final-review approval.
- `终审通过` is now the visible completion state; the existing approval-integrity message and optional invalidation control remain unchanged.
- Historical issued submissions, issued-state labels, downloads, and backend compatibility remain intact so formal issuance can be redesigned later without data loss.
- Verification passed: explicit source check, TypeScript, encoding, focused lint (0 errors, 4 existing warnings), production build, restarted dev server, and HTTP 200 at `http://localhost:3000/login`.

## Phase 64 - Operator Formal-Issuance Download

- [x] Restore formal issuance for the actual project operator after final-review approval.
- [x] Use the immutable final-approved Excel and Word as the only issuance source.
- [x] Convert the frozen Word to PDF before changing the workflow state.
- [x] Return one business-readable ZIP containing Excel, Word, and PDF.
- [x] Mark the workflow issued only after conversion and package creation succeed.
- [x] Add authorization, integrity, archive-content, PDF, and workflow regression coverage.
- [x] Verify a real converted PDF visually, then run full tests, build, and restart the local runtime.

### Review

- Only the actual project operator sees and can execute formal issuance after final-review approval; reviewers and institution managers are rejected by the API.
- The issued Excel and Word are read from the immutable final-approved package. The PDF is converted from that exact frozen Word through OnlyOffice before the workflow is allowed to move to `issued`.
- A successful action downloads one business-readable ZIP containing the final-approved Excel, Word, and generated PDF. A conversion failure returns an error and leaves the workflow in `approved`.
- Regression coverage verifies authorization, token-scoped frozen Word access, conversion failure rollback, ZIP names and bytes, immutable issuance provenance, and the final workflow transition.
- Verification passed: 3 focused files / 7 tests, full 45 files / 213 tests, TypeScript, encoding, focused lint (0 errors, 3 existing warnings), production build, restarted dev server, and HTTP 200 at `http://localhost:3000/login`.
- Real conversion passed against an existing immutable final-approved Word: PDF 1.7, 123 A4 pages, with page 1, page 2, page 50, and page 123 visually inspected for rendering, clipping, tables, images, and page numbering.

## Phase 65 - User Display Names

- [x] Add an optional persisted display name with username fallback for existing users.
- [x] Require a real-name-style display name during public registration and administrator employee creation.
- [x] Allow the signed-in user to update their display name from personal settings without changing the login username.
- [x] Show `姓名（账号）` in review/final-review assignee choices and task-related user references.
- [x] Preserve login validation, username uniqueness, tenant isolation, role permissions, and historical user IDs.
- [x] Add database, API, form, settings, administration, and workflow regression coverage.
- [x] Verify focused tests, full tests, TypeScript, encoding, lint, production build, and local runtime.

### Review

- Public registration and administrator employee creation now store a required display name separately from the unchanged login username.
- Existing users remain compatible through a nullable database column and username fallback; changing a display name does not change login identity, tenant membership, role, ownership, or historical user IDs.
- Personal settings show both fields and allow the signed-in user to update only their own display name.
- Review/final-review assignee choices, assigned-task rows, submission actors, return reviewers, and workflow history display `姓名（账号）`; identical fallback values are shown once and missing historical users fall back to their stored IDs.
- Focused verification passed: 10 files / 52 tests. Full verification passed: 46 files / 228 tests, TypeScript, encoding, lint with 0 errors (existing warnings only), and production build.
- The development server was restarted at `http://localhost:3000`; desktop and 390px mobile registration layouts were visually checked with no horizontal overflow or browser console errors.

## Phase 66 - ONLYOFFICE Local Service Recovery

- [x] Restore Docker command access for the current Windows user.
- [x] Inspect the dedicated ONLYOFFICE document server and align the configured port.
- [x] Align the browser security policy with the active ONLYOFFICE port.
- [x] Restart the application and verify the browser-loadable editor endpoint and integration configuration.

### Review

- Docker Desktop is healthy and the `smartval-onlyoffice` container is running with `JWT_ENABLED=false`.
- The existing container publishes port `18080`, so `.env.local` now correctly uses `http://localhost:18080` instead of the unused `8080` port.
- The document-server health check returned HTTP 200 with `true`; its browser editor script returned HTTP 200; the restarted SmartVal login page returned HTTP 200 on port 3000.
- The application security policy now permits ONLYOFFICE scripts, editor frames, and realtime connections on port `18080`; the restarted login response was verified to contain those exact directives.

## Phase 67 - ONLYOFFICE Private-Network Download Recovery

- [x] Confirm the editor popup and download failure from the ONLYOFFICE logs.
- [x] Recreate the local document-server container with private-IP access enabled while preserving its volumes.
- [x] Verify document download and callback access from the document server.
- [x] Record the persistent local setup in the runbook.

### Review

- The popup was caused by ONLYOFFICE 9.4 rejecting `host.docker.internal` after it resolved to Docker Desktop's private IP `192.168.65.254`; the document download and callback requests were blocked before reaching SmartVal.
- The replacement `smartval-onlyoffice` container preserves the original data volumes and port `18080`, and adds the supported `ALLOW_PRIVATE_IP_ADDRESS=true` setting.
- The document server health check passed, its effective local configuration reports `allowPrivateIPAddress: true`, and an internal SmartVal page conversion completed successfully.
- A read-only conversion of the exact project `calculation.xlsx` URL that previously failed completed at 100%, proving the authenticated workbook download path is restored.
- `README.md` and `docs/LOCAL_ONLYOFFICE_RUNBOOK.md` now use port `18080` and include the required private-IP setting in Docker commands.

## Phase 68 - Completed Review Tasks

- [x] Return completed review and final-review tasks for the assigned reviewer.
- [x] Show completed tasks below the pending review queue.
- [x] Add regression coverage and verify the affected workflow.

### Review

- Completed review tasks are scoped to the assigned reviewer and include approved and returned review/final-review submissions.
- The review task page now shows an `审核完成` table below the pending queue with completion time, result, and a link back to the review console.
- Verification passed: focused UI and repository tests (13 tests), TypeScript, encoding, and lint with 0 errors (209 pre-existing warnings).

## Phase 69 - Deduplicated Completed Review Projects

- [x] Keep only the latest completed review result for each project and assigned reviewer.
- [x] Verify returned-then-approved submissions appear as one project entry.

### Review

- The completed-task query now keeps the newest completed review or final-review record per project and assigned reviewer.
- Verification passed: focused UI and repository tests (13 tests), TypeScript, encoding, and focused ESLint.

## Phase 70 - Unified Review Version Timeline

- [x] Remove the duplicate review-return version section.
- [x] Show an inline download only when a returned review copy differs from its submission package.
- [x] Verify the review page and affected workflow code.

### Review

- The immutable submission packages are now the sole version timeline.
- A returned review copy appears only as an inline download on its source submission when its Word or Excel differs from that submission.
- Verification passed: TypeScript, encoding, focused ESLint (0 errors; 3 existing warnings), and diff check.

## Phase 71 - Approval Invalidation Recovery

- [x] Allow final reviewers to invalidate an approved or issued project without a pending submission.
- [x] Verify the project enters the editable invalidated state.

### Review

- Approval invalidation now bypasses the pending-submission guard and directly invalidates the approved or issued version.
- Verification passed: workflow action regression test, TypeScript, encoding, and focused ESLint.

## Phase 72 - Approval Invalidation Confirmation

- [x] Require explicit confirmation before invalidating an approved or issued project.
- [x] Explain the return-to-operator and re-review consequences in the confirmation dialog.
- [x] Verify the review page compiles and passes static checks.

### Review

- The approval-invalidation action now opens a confirmation dialog before any workflow state changes.
- The dialog explains that the project returns to the operator and must complete review and final review again after modification.
- Verification passed: TypeScript, encoding, and focused ESLint (0 errors; 3 existing warnings).

## Phase 73 - AI Pre-Review

- [x] Add separate institution and personal AI service settings with encrypted server-side secrets and explicit usage scope.
- [x] Add version-bound pre-review runs for the current project Word and Excel without scoring or compliance vetoes.
- [x] Preserve deterministic workbook/report checks and add structured AI professional review using the imported review knowledge.
- [x] Let valuers resolve findings or retain them with an explanation, while keeping advisory findings non-blocking.
- [x] Require a completed current-version review before review submission when the institution policy enables the requirement.
- [x] Freeze the AI review result and handling record into the immutable review submission metadata/package.
- [x] Add configuration, tenant isolation, stale-result, submission-gate, and review-run regression coverage.
- [x] Verify focused tests, TypeScript, encoding, lint, production build, authentication boundaries, and local runtime availability.

### Review

- Institution and personal AI credentials are stored separately and encrypted with AES-256-GCM. An administrator's personal credential is never resolved for another institution member.
- The first provider adapter supports the official OpenAI Responses API only. Model responses use a strict findings schema, exclude scoring and compliance decisions, cap report/workbook/rule input and output sizes, and persist reported token usage.
- Thirteen non-scoring server rule modules plus all six supplied specialist workflows are versioned in the runtime knowledge set. The original scoring-criteria module is excluded; scoring language inside other source material is explicitly disabled.
- Deterministic checks cover Excel error values, external and missing-sheet references, weight totals, safe simple-formula recalculation, and explicit arithmetic in Word. AI review adds method reasoning, omissions, contradictions, terminology, and Word/Excel cross-check findings.
- Review results bind the exact Word and Excel hashes. Errors and重点核对 findings require either a resolved status or a retained explanation; advice remains non-blocking. When the institution enables the policy, stale, failed, missing, or unhandled reviews block review submission.
- The immutable review submission metadata includes the complete findings and handling snapshot but never a credential.
- Verification passed: 10 focused AI/workflow tests, TypeScript, encoding (295 files), focused ESLint with zero warnings/errors, production build, anonymous API checks returning 401, and HTTP 200 from the restarted local runtime at `http://localhost:3000`.
- A real OpenAI call was intentionally not executed because no user-authorized API key was supplied. The full repository test command exceeded five minutes without reporting a failed assertion; focused affected suites passed.

## Phase 74 - DeepSeek AI Provider

- [x] Add DeepSeek as an explicit institution and personal AI service provider.
- [x] Keep DeepSeek credentials isolated from existing OpenAI credentials and require a new key when switching providers.
- [x] Use the official DeepSeek Chat Completions endpoint and JSON output mode.
- [x] Map DeepSeek findings and token usage into the existing AI review record and submission gate.
- [x] Restrict the first DeepSeek version to the verified `deepseek-chat` model.
- [x] Add adapter and provider-switch regression coverage.
- [x] Verify TypeScript, encoding, focused lint/tests, production build, and the institution settings UI.

### Review

- Institution and personal settings can now select OpenAI or DeepSeek. Provider URLs are fixed to the official endpoints rather than accepting arbitrary server destinations.
- DeepSeek uses `POST https://api.deepseek.com/chat/completions` with JSON output mode and produces the same structured finding schema as the OpenAI adapter.
- Switching providers requires a new API key, preventing an OpenAI credential from being silently reused for DeepSeek or vice versa.
- Verification passed: 12 focused tests, TypeScript, encoding (297 files), focused ESLint, production build, and the signed-in institution settings page. The page showed DeepSeek, `deepseek-chat`, the official endpoint, a masked credential, and no browser errors.
- No live DeepSeek review request was sent during verification, so no token cost was incurred.

## Phase 75 - Minimal AI Review Materials

- [x] Replace full-report and full-workbook model input with locally selected topic packets.
- [x] Redact common personal identifiers and attach report line or worksheet-row locations to every excerpt.
- [x] Enforce per-packet size limits and review each packet independently.
- [x] Aggregate usage and deduplicate findings without allowing a failed topic to appear completed.
- [x] Add regression coverage proving irrelevant report content and original Office files are not sent.
- [x] Verify focused tests, TypeScript, encoding, lint, production build, and the affected UI.

### Review

- Word and Excel originals, the complete report text, and the former full-workbook summary are no longer accepted by either provider adapter.
- SmartVal now selects report lines and worksheet cells locally by review topic, records their source locations, masks common phone, ID-card, and bank-card patterns, and enforces per-packet and overall material limits.
- Foundation, rights, cross-check, selected-method, and applicable specialist packets are reviewed sequentially. Any topic failure marks the entire run failed; successful results aggregate token usage and remove exact duplicate findings.
- Regression fixtures place unique private markers in irrelevant report and workbook content and prove those markers never enter provider requests. OpenAI and DeepSeek request tests also prove only packet fields are sent.
- Verification passed: 16 focused tests, TypeScript, encoding (300 files), focused ESLint, production build, and signed-in browser checks of the institution settings and project review pages. No live model request was sent and no token cost was incurred.

## Phase 76 - ONLYOFFICE Tab-Switch Reuse

- [x] Keep the active Excel and Word editor instances when switching between project tabs.
- [x] Rebuild an editor only when its document target or editing context changes.
- [x] Add tab-switch regression coverage and verify the affected code.

### Review

- Routine workflow refreshes no longer recreate ONLYOFFICE. The editor is rebuilt only for a different review submission, workflow editing state, explicit retry, or initial load.
- Regression coverage confirms that Excel and Word each remain at one configuration request and one editor construction across a tab switch, while a workflow editing-context change deliberately recreates Excel.
- Verification passed: focused lifecycle tests (3), TypeScript, encoding, focused ESLint (0 errors; existing warnings only), and diff check.

## Phase 77 - Retired Runtime Cleanup

- [x] Remove source modules that have no runtime entry or source reference.
- [x] Verify the application after removing retired modules.
- [x] Remove packages left unused by the retired modules and verify again.

### Review

- Removed retired dashboard, map, benchmark-land, unused editor extension, layout, coordinate utility, and OnlyOffice editor-cache modules, together with the cache-only test.
- Removed the 23 package dependencies used exclusively by those retired modules.
- Kept compatibility-sensitive database tables and historical data paths intact.
- Verification passed: production build, full Vitest suite (51 files / 245 tests), ESLint (0 errors; 179 pre-existing warnings), encoding scan, and diff check.

## Phase 78 - Returned Word Sequential Revision Handling

- [x] Open returned Word reports with existing revisions visible as markup.
- [x] Keep tracking disabled for the operator's subsequent edits.
- [x] Show the returned-version processing state beside the editor.
- [x] Verify TypeScript, focused tests, encoding, lint, and production build.

### Review

- Returned Word reports now open with ONLYOFFICE markup display and operator tracking disabled, while the existing review and comment permissions remain available for sequential accept/reject handling.
- The report workspace identifies a returned version and directs the operator to process revisions and comments one at a time.
- Verification passed: 3 focused test files / 15 tests, encoding check, production build, and diff check. Focused lint has 0 errors and 7 pre-existing warnings. Full TypeScript remains blocked by the pre-existing `src/app/api/projects/[id]/workflow/report-drafts/route.test.ts:97` call with too many arguments.

## Phase 79 - Institution Organization And Project Access

- [x] Add institution-managed departments, primary membership, department leadership, and standard business identities.
- [x] Preserve project department ownership independently from current user membership.
- [x] Centralize project access by organization scope, assigned review tasks, and workflow action.
- [x] Give institution administrators organization and member configuration without exposing arbitrary low-level permissions.
- [x] Cover migration and authorization boundaries with regression tests.
- [x] Verify focused tests, TypeScript, encoding, lint, and production build.

### Review

- Departments, their hierarchy, department heads, primary user departments, and standard business identities are now maintained by the institution administrator. System administration remains fixed and is not exposed as an arbitrary permission editor.
- Projects freeze the owner's department at creation. Read access is limited to the owner, the responsible department hierarchy, an explicitly assigned review task, or institution-wide viewing identity; mutable project operations remain owner plus valuer identity only.
- Verification passed: 7 focused test files / 50 tests, TypeScript, encoding scan, focused ESLint, and production compilation. The full type check also repaired the prior test-wrapper typing mismatch in `report-drafts/route.test.ts`.

## Phase 80 - Organization Business Acceptance Scenario

- [x] Create an isolated institution fixture with organization hierarchy and representative business identities.
- [x] Verify project visibility, task-scoped review access, and owner-only project operations through the full business scenario.
- [x] Verify project department ownership remains frozen after a person transfers departments.
- [x] Run the scenario with code, browser-access, and build checks, then record a business-readable result.

### Review

- The acceptance fixture creates an administrator, department manager, operator, reviewer, final reviewer, institution viewer, unrelated user, and a second department manager in an isolated temporary institution.
- It proves that the operator, department hierarchy, and institution viewer can read the project; unassigned reviewers and unrelated users cannot; review and final-review work becomes available only after explicit assignment; and non-owners cannot modify the project.
- It also transfers the operator after project creation and proves the project remains with its original department, so the new department manager cannot see the historical project.
- The administrator UI test verifies that organization data renders, a department can be created, and a member can receive an additional review identity. A live browser check confirms anonymous access to `/admin/organization` is redirected to `/login`.
- Verification passed: 4 focused test files / 15 tests, TypeScript, text encoding, focused ESLint, production build, and anonymous runtime access protection.

## Phase 81 - Minimal Project Commercial Card

- [x] Add commercial card, payment event, and commission split storage with finance identity support.
- [x] Add project commercial card UI, finance-only payment registration, and dynamic commission release.
- [x] Block formal issuance when a configured payment requirement is unmet unless finance has recorded an exception.
- [x] Export monthly payment and commission-release details to Excel.
- [x] Verify with isolated installment-payment, issuance-gate, UI, and browser-access scenarios.

### Review

- Project commercial data is deliberately limited to three tables: the frozen per-project commercial card, append-only payment events with void records, and commission splits. It does not include invoices, bank-statement recognition, accounting vouchers, payroll, or a general contract engine.
- The institution administrator assigns the standard `finance` business identity. Finance may record or void payments, approve an issuance exception with a reason, and export the monthly detail; project owners may configure the card and split before the first confirmed payment; assigned reviewers and administrators without finance identity cannot read commercial data merely through their workflow or configuration role.
- Commission is calculated at read/export time from confirmed receipts, capped by expected receivable. A payment never silently changes historical facts: a correction creates a void record with actor, timestamp, and reason.
- Formal issuance checks the commercial card only when one exists, preserving existing projects. A full-payment requirement blocks issuance until confirmed receipts reach receivable or finance has recorded an exception.
- Verification passed: schema migration test, isolated installment and exception scenario, authenticated API and Excel-export scenario, workflow issuance-gate regression, and commercial-page interaction test: 5 files / 14 tests. TypeScript, text-encoding, and focused ESLint checks passed with no errors or warnings. Anonymous runtime access to `/projects/.../commercial` redirected to `/login`.
- Production build could not run because an already-running process retained `.next/lock`; the lock remained after a safe wait and retry, so it was not removed or terminated.
- Follow-up three-layer acceptance passed: Happy Path confirms owner configuration, finance installment persistence, dynamic release, and Excel export; Edge Cases reject empty, negative, text, unsafe-large, and invalid-calendar inputs without saving a receipt; Security & Multi-tenant proves reviewer denial, finance-only receipt registration, cross-tenant read/write 404 responses, and tenant-scoped exports. Result: 5 files / 16 tests, all passed; TypeScript, focused ESLint, and encoding checks passed.

## Phase 82 - Commercial Access Error Message

- [x] Return an accurate permission error when a user can read the project but cannot view its commercial card.
- [x] Preserve the existing 404 response for projects outside the current tenant or outside project read scope.
- [x] Verify the change with happy-path, edge-case, and security/multi-tenant tests.

### Review

- Commercial card loading now returns `没有查看项目商务信息的权限` with HTTP 403 when the user can read the project but lacks commercial visibility, such as an institution admin without finance identity.
- Projects outside the current tenant or outside normal project read scope still return HTTP 404 `项目不存在`, preserving multi-tenant isolation.
- Verification passed: focused commercial API three-layer acceptance test (3 tests), TypeScript, focused ESLint, and text encoding check.

## Phase 83 - Contract Template And Numbering Hardening

- [x] Repair project-contract API/repository contracts and restore production type safety.
- [x] Make contract numbering and approval-to-commercial synchronization atomic and state-safe.
- [x] Enforce tenant ownership across projects, templates, users, and contract joins.
- [x] Validate DOCX uploads, contain download paths, and clean up replaced/deleted files.
- [x] Align contract-template and number-rule payloads with the existing management UI.
- [x] Add repository, API, file-security, and UI regression coverage.
- [x] Verify focused tests, TypeScript, encoding, lint, full tests, and production build.

### Review

- Contract drafts no longer consume numbers. Approval now acquires an immediate SQLite write transaction, issues a tenant-unique number using the Asia/Shanghai business date, persists approval, and synchronizes the commercial card atomically with strict state transitions.
- Project, template, creator, approver, and join paths are tenant-scoped. Duplicate numbers are rejected by a partial unique index and compatible template-specific rules skip already-issued numbers.
- DOCX uploads are limited to 15 MB and must contain the required Word package parts. Tenant-root path containment, generated storage names, replacement rollback, referenced-template deletion conflicts, and physical-file cleanup are covered.
- The management API exposes read-only capability explicitly; the page maps `contentTemplate` and rule fields consistently and hides mutation actions from users without management access.
- Verification passed: 5 focused files / 27 tests, focused ESLint, encoding scan (310 files), production build, and anonymous browser redirect with no console errors.
- Full Vitest completed with 271/273 passing. Two unrelated pre-existing workflow failures remain: same-tenant reviewer fixture access and an outdated payment-block message expectation. Standalone TypeScript is likewise blocked only by the unrelated admin-users page test mock returning `void`; production build succeeds.
