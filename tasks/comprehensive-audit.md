# SmartVal Comprehensive Technical And Security Audit

Audit date: 2026-09-06. Scope is the current local worktree, source, configuration, dependency metadata, and local automated checks. No business code, dependency, database, or test was changed during this audit.

## Remediation Outcome (2026-09-06)

The application-level P1 findings and the feasible P2/P3 findings below were remediated after this read-only audit. Final verification passed with 72 test files / 331 tests, TypeScript, encoding, ESLint with zero errors, and a Next.js 16.3.4 production build. The final production dependency audit reports one high-risk package: `xlsx`; npm reports no available fix, so the current mitigation is bounded upload and bounded real ZIP decompression while a replacement is evaluated.

Deployment-owned controls are not closed by source changes: the reverse proxy must rewrite trusted client-IP headers, enforce request/rate limits and Host/TLS policy, and restrict ONLYOFFICE network access. Historical issuance packages created before PDF retention cannot be reconstructed exactly and now return an explicit conflict instead of silently regenerating a different artifact. Production CSP still permits `unsafe-inline` until the application adopts a nonce-based Next.js rendering design.

## Responsible Person Summary

1. No P0 issue was proven. Six P1 issues should be prioritized before broad production use.
2. The most urgent access risk is a public password-reset endpoint protected only by one global static secret; if that secret leaks, any tenant account can be reset.
3. The management audit-log page currently exposes every tenant's audit records to any tenant administrator.
4. Two ONLYOFFICE paths can make the application server or document server request an attacker-selected internal URL under stated configuration or service-compromise conditions.
5. Office uploads and callback downloads lack complete size, timeout, and decompression limits, creating resource-exhaustion risk.
6. Formal issuance does not retain the generated PDF in its immutable package, weakening post-issuance evidence and recoverability.
7. The current source has useful tenant, workflow, hash, and package-integrity controls; this is not a finding that ordinary project routes have a direct cross-tenant IDOR.
8. Local regression, TypeScript, lint, encoding, and production build all completed; dependency audit still reports 5 high and 2 moderate production vulnerabilities.

## What Was Checked

- Identity and access: sessions, cookies, login protection, route authentication, role/business-role checks, project ownership, reviewer assignment, and tenant predicates.
- Input and external boundaries: Office uploads/downloads, filesystem path handling, ZIP/XML parsing, ONLYOFFICE callbacks/conversion, and AI provider egress.
- Data integrity: SQLite transactions/migrations, workflow compare-and-set, immutable packages, audit evidence, commercial and contract lifecycle.
- Runtime and supply chain: security headers/CSP, production configuration assumptions, dependency advisories, build and test gates.
- This is source review plus local testing, not a production penetration test, cloud/network review, backup restore exercise, or legal privacy assessment.

## Verified Baseline

| Check | Result | Evidence |
|---|---|---|
| `npm.cmd test -- --run --reporter=dot` | Passed: 63 files, 283 tests, exit 0 | 2026-09-06 local run; no skipped test found by `rg "\\.skip\\(|\\.todo\\(" src` |
| `npx.cmd tsc --noEmit` | Passed, exit 0 | 2026-09-06 local run |
| `npm.cmd run lint` | Passed, exit 0; 255 warnings | Encoding scan passed for 321 files; lint has no error threshold failure |
| `npm.cmd run build` | Passed, exit 0 | Next.js compiled and generated 41 static pages |
| `npm.cmd audit --omit=dev --json` | 7 production advisory entries: 5 high, 2 moderate | Next 16.1.6, xlsx 0.18.5, uuid 13.0.0, @xmldom/xmldom 0.9.10 and transitive packages |

## Route And Access Matrix

| Area | Control observed | Conclusion |
|---|---|---|
| Login, registration, captcha | Public by design; CAPTCHA, bcrypt, persistent rate-limit and login-failure storage exist | Forwarded-IP trust gap is listed as P2 |
| Standard project APIs | `withAuth`, `getProjectForReadAccess`, owner checks, and `tenant_id` repository predicates | No direct project-ID cross-tenant read/write bypass found in reviewed routes |
| Workflow, review, downloads | `assertProjectWorkflowAccess`, assignee checks, package/project matching, hashes and manifest validation | Strong positive control; bearer-token URL leakage remains P3 |
| Organization, institution assets, commercial | Session tenant is passed to repositories; commercial acceptance test has tenant-A-to-B denial at `commercial/route.test.ts:203-276` | Broad matrix coverage is incomplete, but tested paths deny cross-tenant access |
| Administrator password reset | Direct public POST with `x-admin-secret` only | P1 exception to normal session/tenant model |
| Audit logs | Admin route returns repository query without tenant predicate | P1 cross-tenant disclosure |
| ONLYOFFICE callbacks | Scoped HMAC tokens plus actor/tenant/project/state validation | Useful control; URL token exposure and resource bounds require work |

## Findings

### P1 - Fix Before Broad Production Use

#### P1-1 Global static-secret password reset bypasses session and tenant boundaries

- Evidence: `src/app/api/admin/reset-password/route.ts:31-80` exports POST directly, compares only `x-admin-secret` to `ADMIN_RESET_SECRET`, finds the target by global username, and updates its password. It has no `withAuth`, role, tenant, rate-limit, or session-revocation control.
- Trigger and impact: anyone with a leaked or misconfigured environment secret can reset an account in any tenant, including tenant administrators. Auto-generated temporary passwords are returned in the response.
- Confidence: high. It requires secret disclosure, so it is P1 rather than anonymous P0.
- Minimum repair: remove this public break-glass route and use the tenant-scoped administrator reset flow. If retained, require authenticated tenant admin, tenant-scoped target lookup, session revocation, rate limiting, short-lived one-time credentials, and audited restricted-network use.
- Reverse verification: unauthenticated, wrong-secret, and cross-tenant-admin requests must fail without changing password; a same-tenant reset must revoke existing sessions. No route test currently covers this endpoint.

#### P1-2 Tenant administrators can read other tenants' audit records

- Evidence: `src/lib/audit-logger.ts:57-59` selects all `audit_logs` without `tenant_id`; `src/app/api/admin/audit-logs/route.ts:13` returns it to any authenticated admin.
- Trigger and impact: an admin in tenant A calls `GET /api/admin/audit-logs` and receives usernames, IPs, actions, and details from every tenant.
- Confidence: high.
- Minimum repair: require `tenantId` in `readRecentAuditLogs`, add `WHERE tenant_id = ?`, pass `session.tenantId`, and add two-tenant regression coverage.
- Reverse verification: create one log per tenant; tenant-A admin sees only A, never B.

#### P1-3 Project owners can forge formal audit events

- Evidence: `src/app/api/projects/[id]/audit-logs/route.ts:38-55` accepts client-controlled `action` and `details` and inserts them into the same `audit_logs` table used for formal records.
- Trigger and impact: any project owner can POST an arbitrary event label such as an approval or payment action. This does not change workflow state, but makes the evidence trail untrustworthy.
- Confidence: high.
- Minimum repair: remove the public write endpoint; generate business audit events only from server-side operations. If client telemetry is needed, store it separately and label it as untrusted.
- Reverse verification: arbitrary owner POST must be rejected; real server workflow event remains recorded.

#### P1-4 ONLYOFFICE PDF conversion response can trigger server-side request forgery

- Evidence: `src/lib/onlyoffice-conversion.ts:34-50` accepts `result.fileUrl` from the converter and fetches it without origin validation or redirect prohibition. `src/lib/onlyoffice-download.ts:8-16` already contains a stricter same-origin validator but is not reused here.
- Trigger and impact: a compromised converter or altered conversion response can supply an internal URL such as loopback or cloud metadata. The application server requests it and returns a response beginning with `%PDF-` to a project reader.
- Confidence: high for the code path; triggering requires control of the converter/response.
- Minimum repair: require HTTPS/HTTP, no userinfo, exact configured document-server origin, `redirect: 'error'`, timeout and stream-size limits.
- Reverse verification: loopback, different origin/port, userinfo, and redirect URLs must be rejected; same-origin PDF must work.

#### P1-5 Unfixed Host header can steer ONLYOFFICE source/callback URLs

- Evidence: `src/lib/onlyoffice-public-url.ts:2-11` falls back to request origin when no fixed public app URL is configured; `src/app/api/projects/[id]/onlyoffice/pdf/route.ts:10-12,37-44` passes the derived URL to Docs. Config routes use the same helper.
- Trigger and impact: when production lacks `ONLYOFFICE_PUBLIC_APP_URL`/`NEXT_PUBLIC_APP_URL` and proxy allows arbitrary Host, an authenticated caller can make Docs request an attacker-selected/internal host, potentially exposing scoped report token URLs.
- Confidence: high code evidence; deployment-dependent trigger.
- Minimum repair: require configured HTTPS public URL in production; reject missing/invalid host configuration; enforce host allowlist in proxy.
- Reverse verification: absent configured URL plus hostile Host fails safely; configured URL is always used.

#### P1-6 Issuance PDF is not retained in the immutable issuance package

- Evidence: `src/app/api/projects/[id]/workflow/actions/route.ts:349-462` creates the PDF and ZIP in memory, but `src/lib/submission-package-store.ts:8-16` stores only Excel, Word, and JSON payloads. Later download rebuilds from stored Office documents.
- Trigger and impact: after the initial issuance response, the exact issued PDF cannot be recovered or hash-verified; a changed/broken converter prevents future reproduction.
- Confidence: high.
- Minimum repair: write PDF into the immutable package before state transition, include its hash in manifest, and download the stored artifact.
- Reverse verification: after issuance, restart or disable converter and prove stored PDF still downloads with same hash.

### P2 - Plan And Fix Soon

| Finding | Evidence and impact | Minimum repair / reverse verification |
|---|---|---|
| Password change leaves old sessions valid | `api/auth/change-password/route.ts:39-48` changes password only; `auth/store.ts:134-138` does not delete sessions; session TTL is 7 days in `auth/session.ts:58-99` | Revoke all sessions or use a session version; two-browser test must make old cookies fail |
| Login/register limits trust client-provided IP headers | login `route.ts:30-44`, register `route.ts:15-29` accept XFF/X-Real-IP as rate-limit key | Trust only proxy-provided client IP and add edge + account controls; changing XFF must not evade the 11th login/6th registration limit |
| Solution template upload has no body, ZIP, or XML resource bounds | `institution/solutions/[id]/files/route.ts:23-54` parses full form and buffers files before preflight | Streaming body limits plus compressed/uncompressed entry/XML limits; chunked oversized and ZIP-bomb inputs return 413/422 without disk write |
| Material and contract uploads can consume memory before limits apply | material route `:110-119` treats missing Content-Length as zero before `formData`; contract upload `:36-64` similarly parses full form first | Transport-level streaming limit, not header/File.size only; chunked large and compressed DOCX inputs are rejected |
| ONLYOFFICE callback download lacks timeout/size limits | `onlyoffice-download.ts:19-23` uses unbounded `arrayBuffer`; callbacks persist returned bytes | Timeout and streaming byte cap before atomic replacement; slow/huge/no-length response leaves original file unchanged |
| Audit writes can fail silently | `audit-logger.ts:40-53` logs and swallows database failure | Critical workflow/payment audit must share transaction or block success; injected insert failure visibly prevents/records critical operation |
| Contract lifecycle lacks immutable actor events | `api/projects/[id]/contract/route.ts:50+` changes contract state without audit/event append | Add append-only transaction-linked event; each state mutation has actor, time, prior/next state |
| CSP is unsafe/incomplete for production | `next.config.ts:4` contains `unsafe-inline`, `unsafe-eval`, localhost-only Docs origin; runtime default conversion endpoint differs | Environment-specific CSP with allowed HTTPS Docs origin; reject localhost/unsafe-eval in production CSP test |
| Migrations suppress non-duplicate failures | `db/schema.ts:528` and later migration blocks catch broad errors | Versioned migration record; only known duplicate-column error is ignored; other failure blocks startup |

### P3 - Defence In Depth And Quality Gates

- ONLYOFFICE scoped bearer tokens are placed in query strings for up to two hours (`src/lib/onlyoffice-token.ts:21-25` and config routes). Logs, proxies, or Docs may retain them. Shorten TTL, redact `access`, constrain Docs network/source, and add replay/source tests.
- State-changing authenticated routes rely primarily on `SameSite=Lax`; no explicit Origin/Fetch-Metadata check was found. Add this as defence in depth, especially before introducing cross-site integrations.
- Coverage reporting has no threshold in `vitest.config.ts:11-19`. Add CI gates for security-sensitive routes and dedicated tests for the P1/P2 cases above. Current suite passing proves regression health, not complete attack coverage.

## Dependency Advisory Assessment

`npm audit --omit=dev` reports 5 high and 2 moderate entries. Do not run automatic fixes. Prioritize a tested Next.js upgrade from 16.1.6 to the advisory-fixed 16.3.4, then uuid 13.0.0 to its patched release and @xmldom/xmldom 0.9.10 to 0.9.12. `xlsx` 0.18.5 has high advisories with no automated npm fix; evaluate a maintained replacement or containment controls before accepting untrusted workbooks. Transitive nanoid, postcss, and sharp findings travel through direct dependencies and should be rechecked after the Next upgrade.

## Positive Controls Observed

- Session tokens are random 32-byte values; SQLite stores SHA-256 token hashes; HMAC comparisons use constant-time functions; cookies are HttpOnly, Secure in production, and SameSite=Lax.
- Standard project access passes session tenant through repositories. Reviewed project, commercial, workflow and submission paths check tenant, owner/organization scope, assignment or hash/package relationships.
- Workflow updates use expected-state compare-and-set; packages include manifest hashes, read-only filesystem permissions, and download-time integrity checks.
- Submission/review paths reject symlinks and use path-safe identifiers; material preview applies type allowlist, `nosniff`, and CSP.
- AI provider selection is fixed to supported providers; outgoing review material has character limits and some phone/ID/bank-number redaction.

## Coverage Gaps And Deployment Checks

Missing source tests include password-reset authorization/session revocation, password-change session invalidation, forwarded-IP spoofing, audit tenant isolation/forgery, ONLYOFFICE SSRF/replay/resource limits, upload ZIP-bomb limits, PDF retention, critical audit failure, migration failure, and production CSP.

Before production, separately verify: fixed public application and ONLYOFFICE URLs; reverse-proxy Host rewriting and security headers; ONLYOFFICE callback JWT/network ACL; OS ownership of document storage; TLS; database/WAL backup and restore; container/base-image CVEs; monitoring/alerting; load/DoS testing; AI data-processing, retention, and cross-border obligations. These are not proven by local source review.

## Recommended Order

1. P1-1, P1-2, and P1-3: close global reset and audit isolation/trust failures.
2. P1-4 and P1-5: lock external URL trust before relying on ONLYOFFICE in production.
3. P2 upload/download limits, session revocation, and IP trust.
4. P1-6 plus P2 audit/migration/contract evidence for appraisal-grade issuance traceability.
5. Dependency upgrade plan and CI security regression gates.

## Audit Limitations

No production secrets, live tenant data, network topology, deployed proxy configuration, cloud controls, backups, or external systems were read. No destructive payload, live SSRF, brute-force, oversized upload, or password-reset request was sent. The reverse-verification cases above are required regression tests for the remediation phase, not attacks executed against a live system.
