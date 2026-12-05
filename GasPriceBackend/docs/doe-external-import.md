# Import DOE prices extracted in a chat

`POST /admin/fuel-prices/doe/import/extracted` accepts company prices already extracted from a DOE PDF. It makes **no OpenAI API calls and no PDF downloads**, and works without `OPENAI_API_KEY`. The chat reads the PDF using its available tools; the backend validates and saves submitted data. Chat subscription usage does not become backend API credit.

This endpoint uses `Authorization: Bearer <CODEX_ADMIN_API_KEY>` and `Content-Type: application/json`. The general admin key, news key and existing news-only MCP OAuth connection do not authorize it. Missing or blank `CODEX_ADMIN_API_KEY` fails closed. Keep credentials in a trusted connection or local environment, never in chat prompts, committed files or scheduled-task text. Deploy the backend and configure the matching shared secret in Render and the task runtime before enabling the schedule. No Auth0 configuration is required for this REST workflow.

## Request

Submit one PDF and its printed coverage period per request. The following is **illustrative data only**, not extracted prices to publish:

```json
{
  "sourceUrl": "https://doe.gov.ph/example-report.pdf",
  "weekStart": "2026-10-27",
  "weekEnd": "2026-11-02",
  "coverageSource": "report",
  "complete": true,
  "rows": [
    {
      "city": "Quezon City",
      "province": "Metro Manila",
      "region": "National Capital Region",
      "oilCompany": "PETRON",
      "fuelGrade": "DIESEL",
      "minPricePerLiter": 60.00,
      "maxPricePerLiter": 65.00,
      "monitoringStart": null,
      "monitoringEnd": null
    }
  ]
}
```

- Required top-level fields: `sourceUrl`, `weekStart`, `weekEnd`, `complete`, `rows`. `coverageSource` defaults to `report`; use `monitoring` only when a clearly report-wide printed monitoring period supplies coverage and no explicit report period exists. Dates use `yyyy-MM-dd`.
- Required row fields: `province`, `oilCompany`, `fuelGrade`, `minPricePerLiter`, `maxPricePerLiter`. `city` may be omitted, null, empty or whitespace for a clearly identified province-level block; it is normalized to an empty city/key in storage. Never invent a city for a province-only table. `region`, `monitoringStart` and `monitoringEnd` may be omitted or null. Monitoring dates apply to that row's original page, never inherited from another page. Supplying null removes existing monitoring metadata when that price is updated.
- Source must be a direct HTTPS PDF URL on the existing DOE PDF host allowlist, including the DOE CloudFront host. The retail-price listing URL itself is not a PDF. The backend validates the URL's shape/host but does not download it or verify the extraction against the PDF; the authenticated submitting agent must verify provenance, dates, column alignment and values.
- Coverage spans at most eight inclusive days; its start cannot exceed tomorrow in Philippine time. Monitoring dates require both endpoints or neither, in order, spanning at most eight inclusive days. Their start cannot exceed tomorrow in Philippine time; their end may extend beyond tomorrow so an already published weekly report can be imported immediately. Printed PDF coverage takes precedence over listing labels. Do not invent missing coverage.
- Include 1–4000 rows, at most 2 MiB of JSON per request. Locality/company/region strings have the existing 100-character limits. Supported grades are `RON 100`, `RON 97`, `RON 95`, `RON 91`, `DIESEL`, `DIESEL PLUS`, `KEROSENE`.
- Prices must be JSON numbers from PHP 1–300, with at most two decimal places and minimum no greater than maximum. For one printed price, submit that value as both endpoints. No inferred, rounded or estimated prices.
- Submit named company prices only. Omit independent, common-price and overall aggregates and blank cells. Identical duplicate cells are counted and deduplicated; conflicting duplicates, including monitoring dates, reject the whole request.
- Unknown or repeated JSON properties, missing required values, malformed JSON, null rows, wrong types and invalid rows return HTTP `400` before queueing anything. Revalidate persisted payloads before writing prices. Invalid submissions never partially write prices.
- `complete: true` is the submitter's assertion that every page and eligible named-company cell in that PDF was read and accounted for. Use `false` for a partial extraction; it saves valid submitted rows but leaves the report partial and the job `completed_with_gaps`. Never assert completeness for an unreadable, truncated, or page-batched submission. Province-only company prices count toward completeness. A readable section with no eligible company prices (blank/No LFRO/zero placeholders, for example Romblon) adds no rows and does not itself make the report incomplete.

## Queue, verify and retry

The POST returns HTTP `202` with the standard `ApiResponse` envelope, `data.mode: "extracted"`, `data.jobId`, `data.statusUrl`, and a matching `Location` header. Acceptance means the request is queued, not that prices have been saved. No change to the older API-backed import endpoints is required.

Poll the returned `GET /admin/fuel-prices/doe/import/extracted/jobs/{jobId}` URL with the same Codex authorization every 2–5 seconds until `completed`, `completed_with_gaps`, `failed` or `interrupted`. Both endpoints retain the shared one-second admin cooldown and return `401`/`429` through the existing middleware. Follow `Retry-After` when rate limited.

The shared durable worker slot serializes external submissions with other DOE imports across hosts. Requests survive client disconnects and server restarts; an interrupted job requires a new POST. Polling returns the source URL summary, progress/status and final result, without echoing the submitted row array. Final `data.result` includes `added`, `updated`, `priceRows`, `status`, coverage dates and duplicate counts. Its `model` is `external:submitted`; usage/cost are null because no backend AI request ran.

Prices are upserted by report week, canonical locality, company and fuel grade (an empty city identifies the province-level range, separately from every named city) using the existing importer. Repeating unchanged data creates no duplicate price rows and preserves price timestamps; a complete repeated import reports `already_imported`. Corrections update matching prices. Repeated POSTs can create separate job records, so poll a known job before resubmitting after a timeout. Omitted rows are retained, never deleted. Report counts and affected research-cache expiration are saved in the same transaction as prices. The backend records no fabricated PDF content hash or extraction page cache.

## Daily scheduled task and separate environments

Use `CODEX_ADMIN_API_KEY` as an application-owned shared secret. It is not an OpenAI subscription key or OpenAI API credential. It grants access under `/admin/fuel-prices/doe/import/extracted` and to the [externally extracted fuel-adjustment import](fuel-adjustments.md#externally-extracted-notice-json) at `/admin/fuel-prices/adjustments/import/extracted`; other admin operations retain their existing credentials. The dedicated job route returns only `mode: extracted` jobs. Both new reads are in `RouteRegistry.Admin` and retain the existing shared admin rate limit; wait at least two seconds between API requests and respect `Retry-After`.

1. Generate a long random secret (for example, `openssl rand -hex 32`). Set it as `CODEX_ADMIN_API_KEY` in the existing Render backend environment using `.env.doe-render.example` as a template. Keep the backend's other required settings, including `ADMIN_API_KEY`. Deploy this change.
2. Copy `GasPriceBackend/.env.doe-task.example` to `.env.doe-task` in the repository root. Set its `CODEX_ADMIN_API_KEY` to the same value and verify `DOE_API_BASE_URL`. Restrict the private file with `chmod 600 .env.doe-task`. The file is gitignored. Never paste its contents into chat or automation text.
3. The helper loads this file directly without executing shell code. Runtime environment variables take precedence. For a different task environment, provision those two variables there or pass `--env-file /private/path/to/file`. Render uses its configured environment variables; ASP.NET does not automatically load these example dotenv files. A local file does not automatically transfer to ChatGPT/cloud environments.
4. Enable the daily 09:00 Asia/Manila automation after deployment and configuration. A local desktop automation needs the computer and app available; a cloud task needs its own configured environment, network access, and HTTP/PDF tools. The news MCP connector does not expose these DOE routes.

The scheduled agent follows `GasPriceBackend/agents/doe-scheduled-import.md`. It discovers the latest PDF per section/subdivision, verifies printed coverage, checks the DB, extracts every page only for missing/incomplete reports, submits a complete PDF at a time, polls and reports results. A newer period in one section must not hide a missing report in another section.

### Check the database before extraction

```bash
python3 GasPriceBackend/scripts/doe_task.py check 'https://doe.gov.ph/actual-report.pdf'
```

This calls `GET /admin/fuel-prices/doe/import/extracted/reports?sourceUrl=<encoded-PDF-URL>`. The standard response `data.reports` lists exact source matches with coverage, status, row count and import timestamp. Stop for that report only when its printed coverage matches a saved report with `status: imported` and `priceRows > 0`. A partial record or a different coverage period is eligible for extraction. If every latest section report is already complete, report “Records already exist” and end that run; keep the recurring schedule enabled. DOE can replace a PDF at the same URL: this check follows source URL and coverage, not binary revision detection; explicit corrections with unchanged identity require manual review/reimport.

### Submit and verify

```bash
python3 GasPriceBackend/scripts/doe_task.py submit /private/path/report.json --receipt /private/path/new-job-receipt.json
# Resume polling an accepted job after a timeout:
python3 GasPriceBackend/scripts/doe_task.py poll JOB_UUID
```

Use a private persistent task directory for payloads and receipts so later runs can resume pending jobs. The helper reserves a receipt before sending, saves acceptance before polling, rejects reuse of an existing receipt, refuses HTTP redirects, and never logs the secret. If a receipt says `submission_pending`, the POST outcome is uncertain: check saved reports before any retry. A successful POST alone is not success. The helper polls for up to ten minutes and exits unsuccessfully for gaps, failures, interruption or timeout; continue polling known jobs instead of blindly resubmitting. Confirm the saved report after completion. This is an HTTP helper; the scheduled agent performs the PDF extraction with its tools. It invokes no OpenAI API itself.

## Checks

```bash
dotnet build GasPriceApp.sln
dotnet run --project GasPriceBackend/tests/DoeExtractedImportChecks
# Optional real database/worker checks against a disposable localhost cluster only:
DOE_TEST_PGPORT=55432 dotnet run --project GasPriceBackend/tests/DoeExtractedImportChecks
```

Offline checks run a local HTTP server with captured job writes, the real auth/rate-limit middleware and no network clients. Optional PostgreSQL checks use only database `gasprice_doe_submitted_test`, apply migrations, and clear its import/price/report/research-cache tables. Never point them at production.

## Reading scanned PDF pages

Image-only pages are valid DOE sources. For example, North Luzon's December 1–7, 2026 PDF has six pages without selectable text (pages 14–19). Check each such page in the rendered PDF, including its date and any table continued from the previous page.

1. Render the original page at a resolution that makes the table readable. Inspect the full page for its headings, coverage dates and table layout, then zoom in or crop to read dense rows and columns.
2. Use local OCR when available. Cross-check its output against the image. If OCR produces no text, misses a populated cell, or merges digits, read the image directly. Verify each cell's locality, named company, fuel grade, decimal marks and both printed endpoints. For continuing tables, confirm that the earlier headers and locality still apply before carrying them forward.
3. Count a page as verified once its content is accounted for. Apply the same price plausibility and review rules to rows read from images. Omit an individual unreadable or invalid cell, retain its printed evidence and submit the verified rows with `complete: false`. If a whole page remains unreadable or its company or locality alignment cannot be established after image inspection, hold that report and identify the affected pages.

## Source cells that need review

After inspecting **every page and eligible company cell**, omit individually invalid/unreadable source cells and unresolved price outliers, retain their exact printed evidence, and submit the whole PDF's verified valid rows with `complete: false`. Do not send zero, manufacture a second endpoint, or treat an invalid mixed range such as `81.00–0.00` as `81.00–81.00`. Blank/No LFRO/all-zero unavailable cells alone are not unresolved eligible prices. Unreadable whole pages or ambiguous locality/company alignment still block a verified submission.

### Price plausibility review before submission

Passing the REST boundary's PHP 1–300 validation and matching the printed PDF are necessary but do not establish that a price is credible. Before every new or changed external submission, check both endpoints of every eligible cell, including single-price cells, against comparable current prices. Run this check after all pages have been read and before asserting completeness:

1. Build a fixed comparison set from distinct, numerically valid named-company cells in the same PDF, coverage period and exact fuel grade. Exclude independent/aggregate prices, blanks, zero placeholders, duplicates, known unresolved cells and the cell being checked. Prefer the same province when at least five other cells exist; otherwise use the same established region when at least five other cells exist. Never mix grades or silently combine different regions. Give each comparison cell one vote, using `(minimum + maximum) / 2`; use the usual median, averaging the middle two values for an even count. Evaluate all candidates against these fixed sets; do not iteratively remove peers to make an outlier pass.
2. Flag the entire candidate cell if either endpoint is **below 50% or above 150%** of that peer median. Check endpoints separately, not only the candidate midpoint, so an ordinary-looking midpoint cannot hide an implausible range endpoint. Exactly 50% and 150% do not trigger this rule. For example, with a PHP 70 median, both `5.20–5.20` and `5.20–75.00` require review even though they pass numeric validation.
3. Where verified prior data is available, also compare each endpoint with the corresponding endpoint for the exact locality/province, company and grade in the most recent preceding, non-overlapping report whose coverage start is within 14 days. Use verified retained payloads or an already authorized read; exclude unresolved prior cells, estimated prices and forecasts. Flag a relative change **greater than 30%**, calculated as `abs(current - previous) / previous`. Other weeks are comparison evidence only, never replacement prices. If a peer set or prior baseline is unavailable, record that limitation in the audit; do not invent a baseline or describe that check as passed. Inspect sparse cases manually for source anomalies before asserting completeness.
4. These thresholds trigger review, not automatic price correction or proof that DOE is wrong. Re-read the original page and verify grade, locality, company alignment, decimal placement and both endpoints. Correct an OCR/transcription mistake only when the original PDF clearly supplies the correct values. If the original still prints the outlier, omit the entire cell and retain it as unresolved using the same review ledger as incomplete ranges. A PDF match or a passing numeric range alone does not resolve an outlier. Resolve only with corrected authoritative source evidence or an explicit user decision supported by retained evidence.
5. Keep the existing review schema: in `error`, record which endpoint triggered, comparison type, median or prior endpoints, peer count, scope/coverage, threshold and source/audit references. Preserve the exact `printedValues`, PDF page and row identity. Retain the comparison inputs and unavailable-baseline notes in the private audit alongside the payload and receipt. Count one unresolved cell once in **Needs review**, even when multiple checks or both endpoints trigger. Continue inspecting every remaining page/cell, submit all verified valid rows once per entire PDF with `complete: false`, and do not report “no unresolved cells” until this review is finished. If every candidate is withheld, retain the reviews and report that there are no verified valid rows to submit; never send an empty payload.

If an outlier is already saved, recording its review or omitting it from a new payload does **not** remove it: this endpoint upserts and retains omitted rows. Report a database removal/quarantine blocker until an authorized correction is verified. Keep the report partial, recalculate its saved row count after removal and expire affected caches through an authorized backend/database operation. Never repeat POSTs to attempt deletion, reinsert a removed cell, or clear its review merely because it was removed. Reuse the known job for unchanged partial data; a historical completed job does not prove the current report is complete after a manual correction.

Known example: North Luzon November 24–30, 2026, page 4, Ilocos Sur / Bantay / CALTEX / RON 91 prints `5.20–5.20`. This requires review, separately from the November 17–23 Lingayen mixed-zero range. Do not assume a missing digit or substitute a neighboring price. Retain its unresolved ledger even after its saved row is removed.

Keep review evidence outside the REST body; unknown request properties remain rejected. Supply a private review file to the repository helper:

```bash
python3 GasPriceBackend/scripts/doe_task.py submit PAYLOAD_FILE --receipt NEW_RECEIPT_FILE --review-file REVIEW_FILE
python3 GasPriceBackend/scripts/doe_task.py poll JOB_UUID --receipt EXISTING_RECEIPT_FILE
```

Review file schema (the known source issue, not a price row):

```json
{
  "sourceUrl": "https://d24qbtp4vooyzi.cloudfront.net/api/media/file/North%20Luzon%20Liquid%20Fuels%20Price%20Monitoring%20Report%20for%2017-23%20November%202026.pdf?prefix=dev%2Fmedia",
  "weekStart": "2026-11-17",
  "weekEnd": "2026-11-23",
  "rowErrors": [{
    "id": "p8-pangasinan-lingayen-flying-v-diesel",
    "status": "unresolved",
    "pageNumber": 8,
    "province": "Pangasinan",
    "city": "Lingayen",
    "oilCompany": "FLYING V",
    "fuelGrade": "DIESEL",
    "printedValues": ["81.00", "0.00"],
    "error": "Mixed nonzero/zero range; zero is outside PHP 1–300 and the missing endpoint cannot be inferred."
  }]
}
```

The helper stores a canonical source/coverage-keyed ledger in `.doe-task-state/report-reviews/`, copies review evidence to `RECEIPT.review.json` before submission, and preserves `RECEIPT.terminal.json` and `RECEIPT.summary.json` after polling. The original accepted job receipt is retained for recovery. Resolve a cell explicitly with `status: resolved` and an evidence-based `resolution` note; retain prior issue IDs/history. A supplied review file cannot silently remove older cells. The helper automatically reloads the ledger on subsequent submissions, rejects `complete: true` while unresolved cells exist, and rejects rows for unresolved locality/company/grade keys. Inspect source revisions and prior payloads before resolving issues; changing an ID is not a resolution.

`check` includes local `localReviews` plus each saved report's `needsReview` count and `canSkip` flag. A saved partial report or unresolved ledger is never already complete. For unchanged partial data and reviews, retain/reuse the known terminal job instead of creating identical daily submissions; re-extract and upsert when source evidence or valid rows change. Always check known receipts/jobs before POST. After partial submission, verify both terminal `completed_with_gaps`/result `partial` and the saved report's coverage, `partial` status and valid row count. The helper retains its nonzero exit for partial jobs; that is an explicit gap result, not permission to retry the POST.

The backend already persists report `partial` status and durable job result JSON with `rowErrors`/`rowsSkipped`. Externally omitted source cells never reach its row validator, so those backend fields can remain empty/zero even when local `Needs review` is positive. Preserve backend fields unchanged and keep omitted-cell evidence separately. **No backend change or deployment is required for this desktop task-state persistence.** To persist the detailed evidence in the backend database as well, a future API change would need a validated optional review collection on `DoeExtractedImportRequest`, mapping into durable job `ResultJson`/`DetailsJson` (and exposing reviews on report reads). Existing JSON job fields could store it without a new table; a durable report-level review property/table would require an EF migration. This run does not deploy that extension.

Every result summary uses `Region | Coverage | Added | Updated | Needs review`, with the unresolved-cell count and details below (PDF page, province, city, company, fuel grade, printed values, reason). Keep date/access/deployment blockers separate from cell counts. Preserve all printed coverage and monitoring dates, including Visayas. Import newly published reports on the next check without waiting for the monitoring period to end. A deployed backend with the updated weekly monitoring validation is required; a date rejection from an older deployment is a deployment blocker, never permission to shorten dates or remove metadata.
