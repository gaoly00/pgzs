# Local ONLYOFFICE acceptance runbook

Date: 2026-07-19
Scope: current Excel, Word, review, and issuance workflow on Windows with Docker Desktop

## 1. Prerequisites

- Docker Desktop is installed and running.
- SmartVal dependencies are installed with `npm install`.
- A real institution `.xlsx` and matching `.docx` are available for final compatibility acceptance.
- The workbook is standard `.xlsx` without VBA, external workbook links, or third-party plugins.

## 2. SmartVal configuration

Add these values to `.env.local`:

```env
SESSION_SECRET=<required-random-secret>
ADMIN_RESET_SECRET=<admin-reset-secret>
NEXT_PUBLIC_ONLYOFFICE_DOCS_URL=http://localhost:18080
ONLYOFFICE_PUBLIC_APP_URL=http://host.docker.internal:3000
ONLYOFFICE_CALLBACK_SECRET=<separate-random-secret>
```

- The browser loads ONLYOFFICE from `NEXT_PUBLIC_ONLYOFFICE_DOCS_URL`.
- The document server downloads files and posts callbacks through `ONLYOFFICE_PUBLIC_APP_URL`.
- In Docker Desktop, `host.docker.internal` points from the container to the Windows host. Container `localhost` does not.
- `ALLOW_PRIVATE_IP_ADDRESS=true` is required because current ONLYOFFICE releases otherwise reject the Docker Desktop private address used by `host.docker.internal`.
- `ONLYOFFICE_CALLBACK_SECRET` falls back to `SESSION_SECRET`, but keep them separate outside local development.
- Scoped file/callback tokens currently have no expiry. Routes re-check the actor, tenant, project, and current edit permission on every request; still keep the URLs private and rotate secrets deliberately.

## 3. Start services

Remove a stale local document-server container if necessary:

```cmd
docker rm -f smartval-onlyoffice
```

Start ONLYOFFICE Docs. The current SmartVal integration uses its own scoped callback URL signatures and does not sign the full ONLYOFFICE config JWT, so built-in JWT must be disabled:

```cmd
docker run -d --name smartval-onlyoffice -p 18080:80 --restart=unless-stopped -e JWT_ENABLED=false -e ALLOW_PRIVATE_IP_ADDRESS=true onlyoffice/documentserver
```

Start SmartVal in the project directory:

```cmd
npm.cmd run dev
```

Check both endpoints:

```text
http://localhost:3000
http://localhost:18080
```

## 4. Prepare institution versions

1. Sign in as an administrator or manager.
2. Open `/admin/templates` and create a solution draft.
3. Upload the institution `calculation.xlsx` and matching `report.docx` template.
4. Publish the solution. Publication must pass file validation, `_SmartVal` workbook preflight, and Word block-placeholder validation.
5. Optionally publish fixed/regional/market/method/policy content under `/admin/content`.

Do not continue if publication reports missing contract keys, invalid ranges, external references, or missing Word placeholders.

## 5. Initialize a project

1. Open `/projects/new`.
2. Select the published institution solution and create the project.
3. Confirm these isolated project files exist:

```text
data/documents/{tenantId}/{projectId}/calculation.xlsx
data/documents/{tenantId}/{projectId}/report.docx
data/documents/{tenantId}/{projectId}/solution-source.json
```

Changing a project file must not modify the published files under `data/solutions`.

## 6. Excel acceptance

Open the project `/calculation` route.

Verify:

- ONLYOFFICE Spreadsheet loads the actual multi-sheet workbook;
- formulas, merged cells, number formats, named ranges, row/column sizing, and print areas render correctly;
- formulas recalculate in ONLYOFFICE and their saved cached values are visible to SmartVal extraction;
- the `_SmartVal` sheet and semantic keys are intact;
- editing and forced save update `calculation.xlsx`;
- reopening the route retains the saved value;
- replacing an existing workbook creates a previous version under `Versions/Calculation`;
- reviewer or pending/approved workflow states open the workbook in view mode.

This is the required real-XLSX gate. Generated automated fixtures cannot validate an institution workbook's formulas or presentation fidelity.

## 7. Word acceptance

Open `/report`.

Verify:

- ONLYOFFICE Document Editor loads the project `report.docx`;
- styles, page setup, headers/footers, tables, fields, and print layout render correctly;
- a manual edit saves through the callback and survives reopening;
- a generated report draft does not overwrite the main report automatically;
- explicitly adopting a draft backs up the old report before replacing it;
- reviewer mode exposes review/comment behavior only during the applicable pending stage.

## 8. Review and issuance acceptance

Use `/review` with separate valuer, reviewer, and manager/admin accounts:

1. As valuer, submit review and confirm package sequence 1 is created.
2. As reviewer, add an issue and confirm approval is blocked while it is open.
3. Resolve the issue, then approve review.
4. As valuer, submit final review and confirm package sequence 2 is created.
5. As manager/admin, approve final review.
6. Change either Office file and confirm approval becomes invalidated; repeat submission/approval as needed.
7. With unchanged approved files, formally issue and confirm an `issuance` package is created with status `issued`.
8. Confirm all package integrity indicators are valid and the issuance predecessor hashes match the approved final-review hashes.

Each package directory must contain:

```text
calculation.xlsx
report.docx
extraction.json
preflight.json
content.json
review.json
manifest.json
```

## 9. Automated checks

Run before the manual browser gate:

```cmd
npm.cmd test -- --run
npm.cmd run lint
npm.cmd run build
```

The focused cross-layer regression is:

```cmd
npm.cmd test -- --run src/lib/__tests__/solution-to-issuance.integration.test.ts
```

## 10. Troubleshooting

### Download failed

Confirm the document server can reach SmartVal:

```env
ONLYOFFICE_PUBLIC_APP_URL=http://host.docker.internal:3000
```

Do not use `http://localhost:3000` for a Docker Desktop container callback.

### Save callback fails

Confirm `ONLYOFFICE_CALLBACK_SECRET` did not change while the editor was open, then reload the editor to obtain new signed file/callback URLs. Check SmartVal logs for download or file validation errors.

### Port 8080 is occupied

Map another host port and update the browser-facing URL together:

```cmd
docker run -d --name smartval-onlyoffice -p 8081:80 --restart=unless-stopped -e JWT_ENABLED=false -e ALLOW_PRIVATE_IP_ADDRESS=true onlyoffice/documentserver
```

```env
NEXT_PUBLIC_ONLYOFFICE_DOCS_URL=http://localhost:8081
```

### Production deployment

Do not expose the local configuration unchanged. Use TLS, persistent volumes, strong secrets, restricted ingress between services, backups for both SQLite and `data/documents`, and a documented ONLYOFFICE version. The current local-filesystem model supports one SmartVal application node unless a shared storage/coordination layer is added.
