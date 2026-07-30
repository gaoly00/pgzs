# SmartVal 内部分享 PPT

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
