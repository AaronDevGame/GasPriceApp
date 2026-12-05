# Changelog

All notable changes to this project will be documented in this file.

---

## [Unreleased]

## [1.19.0] - 2026-12-06

### Added
- Accept manual and photo-assisted station price reports, record the reporting guest or admin, and publish the latest approved observation per fuel grade.
- Let admins publish their own reports and inspect, approve, or reject pending guest reports.

### Fixed
- Distinguish locations outside the Philippines from unresolved coordinates in the local fuel prices API.
- Read segmented display prices when their fuel grades are clear, and match prices beneath their labels or on a shared line.

## [1.18.0] - 2026-12-02

### Added
- Include the original DOE price used for each company estimate in the map feed.
- Include prior-week DOE prices and comparable per-liter changes in the company price browser.
- Include company-level estimates in the map feed when confirmed adjustments provide enough coverage to estimate city prices.

### Fixed
- Require the scheduled DOE import agent to review implausible price endpoints against current same-grade peers and verified prior prices, retain unresolved cells as partial-report gaps, and prevent reimporting an already removed outlier. This changes agent instructions only; API validation is unchanged.
- Show confirmed company announcements in general fuel advice when the selected adjustment date has no active nationwide confirmation.
- Accept published DOE weekly monitoring periods before their end date approaches. Preserve printed dates while rejecting reversed, unpaired, overlong periods and starts beyond tomorrow in Philippine time.

## [1.17.0] - 2026-11-27

### Added
- Include Gasoline 95 ranges in map price responses when the selected city report contains that grade.

### Fixed
- Default the Fuel Prices summary and DOE company list to the City of Manila when no location is selected.

## [1.16.0] - 2026-11-26

### Added
- Return latest applied confirmed adjustment context through `currentAdjustments` in fuel advice, including company-specific DOE records in the nationwide view while preserving their company names and sources. Keep forecasts and nationwide buying advice separate; expired or newer applied events block older rollback context.

### Fixed
- Keep confirmed DOE company adjustments that start before 6:00 AM PHT eligible for refueling advice until the following week's 6:00 AM rollover, unless an earlier source expiry or confirmed replacement applies.
- Keep confirmed current-adjustment reports visible when an earlier company report for the same change expires. Conflicting reports still block refueling reassurance.

## [1.15.2] - 2026-11-23

### Changed
- Bump the project and API version to `1.15.2`. This release changes version metadata only; no database schema changes are required.

## [1.15.1] - 2026-11-21

### Changed
- Bump the project and API version to `1.15.1`.
- Wake fuel-news push delivery processing after committed outbox writes instead of polling an empty database. Recover pending sends/receipts on startup and schedule retries/receipt checks at their stored deadlines; retain cross-host advisory locking. Wake signals are local: all publisher instances must run the enabled worker, and a crash between commit and signaling requires startup or another wake to rediscover durable work.
- Extend per-city map-price cache validity, including unavailable results, from five minutes to six hours. Preserve earlier expiry at confirmed adjustment effective times, Philippine midnight, and report-validity cutoffs; price calculations and private/no-store HTTP responses remain unchanged.

## [1.15.0] - 2026-11-20

### Added
- Label map prices as DOE reported or estimated, retain original reports for up to 30 days with an outdated flag after seven days, and calculate company-specific gasoline/diesel estimates only from complete, nonconflicting confirmed adjustments. Preserve original ranges, dates and adjustment sources; exclude forecasts and future changes.

### Changed
- Bump project and API version to `1.15.0`.
- Import verified valid DOE company cells as partial reports when individual source cells need review. Retain private review ledgers and receipt sidecars, prevent unresolved cells from being marked complete, and include unresolved-cell counts in scheduled summaries.
- Stop idle DOE import database polling. Wake for newly queued imports, check durable jobs on startup, and retain timed checks only for enabled automatic imports, active-job recovery, busy queues, or failures. Keep heartbeats during active imports.

## [1.14.0] - 2026-11-13

### Added
- Add versioned, attributed Philippine city/municipality GeoJSON and geographic index, plus authenticated batch map-price reads using confirmed RON 91 gasoline and ordinary diesel. Match PSGC boundaries to stored DOE cities without province/region fallback, external AI or geocoding; include explicit missing coverage, bounded requests, rate limits, cache metadata and a documented freshness policy.
- Add public `GET /fuel-advice?fuelType=gasoline` with optional company selection and `gas_now`, `wait`, `neutral`, or `unknown` advice from structured confirmed news and existing DOE adjustments. Include source evidence, forecast context, UTC timing and bounded validity; handle date-only notices and conflicting sources conservatively.
- Add Codex-scoped `POST /admin/fuel-prices/adjustments/import/extracted` to validate externally extracted DOE notice JSON and synchronously upsert company adjustments without PDF downloads or OpenAI calls.
- Support province-level DOE company ranges with a required province and optional city, repeat-safe storage, newest-coverage city/province lookup, scoped browse/results and province-wide cache expiration. Preserve empty/no-price sections without completeness gaps.
- Add Codex-scoped DOE report lookup and extracted-job polling, a separate scheduled-task environment template, a credential-safe HTTP helper and a daily import runbook.

### Changed
- Bump project and API version to `1.14.0`.
- Default missing confirmed fuel-advice effective times to 06:00 Philippine time on the announced date, returned in UTC with `isEffectiveTimeDefaulted`. Prefer explicit announcement times and preserve the stated date; forecasts remain unconfirmed.
- Require `CODEX_ADMIN_API_KEY` instead of `ADMIN_API_KEY` for externally extracted DOE imports. Return a polling URL under the same credential scope; leave other admin and news credentials separate. Configure matching Render/task secrets before enabling scheduled imports.

### Fixed
- Include eligible city prices from DOE reports hosted on the approved CloudFront distribution in map batch results.

## [1.13.0] - 2026-11-07

### Added
- Add admin-only `POST /admin/fuel-prices/doe/import/extracted` for externally extracted DOE company prices, with strict request validation, durable job polling, transactional upserts/cache expiration and explicit complete/partial report status. Require no OpenAI key or API calls; document the payload and future scheduled-chat workflow.
- Add indexed source URL, section, subdivision, and listing-week metadata to DOE page caches for manual database inspection without changing cache identity or AI usage. Existing entries are labeled when reused; direct PDF imports have no listing metadata.

### Changed
- Bump project and API version to `1.13.0`.

### Fixed
- Allow OAuth resource metadata discovery bursts up to 60 requests per minute per IP, independently of authenticated MCP traffic, so scheduled news connections can initialize without hitting a one-second cooldown. Preserve bounded rate limits and Retry-After responses.
- Resolve DOE report dates after scanning every page, prefer explicit report coverage anywhere in the PDF, and use a single clearly report-wide monitoring period only when explicit coverage is absent. Persist the date source and expose resolved dates, date source, and report-level date errors in page progress; reject ambiguous or conflicting ranges without saving report prices.
- Preserve sanitized extraction HTTP status, error code, and request ID in DOE page failures. Retry transient HTTP/network failures with a cancellation-aware delay and respect Retry-After; stop retrying permanent request/authentication/quota errors or server delays over one minute. Preserve the existing one retry for invalid extractor output.
- Keep DOE report coverage separate from DATE MONITORING, survey, and collection periods so continuation pages inherit the report week without a false coverage mismatch. Persist nullable monitoring dates per price row, expose them in price feeds and page progress, and retain rejection of conflicting report coverage or invalid monitoring ranges. Existing rows remain undated until re-imported; revised extraction rules invalidate prior page caches.

## [1.12.1] - 2026-11-06

### Changed
- Bump project and API version to `1.12.1`. This release changes version metadata only.

## [1.12.0] - 2026-11-06

### Added
- Add an OAuth-protected `/mcp` Streamable HTTP endpoint for fuel-news history, article reads and validated publishing on the existing backend. Require signed resource-audience tokens, a publisher subject allowlist and scopes; keep MCP and MCP publishing disabled by default. Reuse the existing atomic news import and notification outbox without exposing or copying `NEWS_API_KEY`, and document Render setup and the remaining OAuth/client configuration.

### Changed
- Bump project and API version to `1.12.0`.
- Require a separate `NEWS_API_KEY` for news admin imports and revision history, reject the general admin key on those routes, and deny the news key access to other admin routes. Missing news-key configuration leaves public reads and unrelated admin operations available.
- Simplify the fuel-news publisher's editorial format to a status-aware headline, a one-sentence preview, 1–2 short paragraphs, optional calculated impact and 1–3 sources. Document a local subscription-based scheduled publishing prompt and its required backend connection without changing the API contract.

### Fixed
- Use printed DOE PDF coverage dates instead of rejecting valid reports when the DOE listing date differs. Log listing mismatches, retain page-to-page date validation, return extracted dates in whole-PDF results and completed job status, and reuse saved PDF coverage for city imports.

## [1.11.0] - 2026-10-15

### Fixed
- Queue DOE extraction benchmarks with HTTP `202` and admin-only job polling, persist AI/hybrid page progress and final comparisons, and continue execution after client disconnects so slow benchmarks avoid reverse-proxy timeouts. Reuse the durable DOE worker slot without writing fuel prices or extraction caches.

### Added
- Add admin-only `POST /admin/fuel-prices/doe/benchmark` to compare fresh AI extraction with experimental local NCR table extraction and per-page AI fallback, returning rows, differences, timing, usage, and estimated API savings without database writes.

### Changed
- Bump project and API version to `1.11.0`.
- Estimate GPT-6 Luna extraction costs and apply the published long-context token rate multiplier.

## [1.10.4] - 2026-10-09

### Changed
- Bump project and API version to `1.10.4`.
- Pause automatic DOE latest-price imports by default to save extraction tokens. Set `DoeImport__ScheduleEnabled=true` to resume the six-hour schedule; manual and already queued imports remain available.
- Queue manual DOE city/province and source-URL imports with HTTP `202`, a job ID, and the shared job polling URL. Persist requests and final results, and serialize individual and bulk imports through one durable queue.
- Show expected and extracted dates in DOE page coverage mismatch errors, with separate messages for missing, malformed, and invalid date ranges.
- Refresh location research caches when newly imported DOE company prices become available, so prior website or AI results do not hide newer DOE rows.
- Prefer fresh DOE city/company pump prices on fuel-price cache misses before configured websites and AI web search.
- Group fuel-adjustment read results by notice week and report the actual number of returned weeks alongside the requested limit.
- Report DOE notice imports as `imported`, `updated`, or `already_imported`, count only changed rows as updated, and leave saved timestamps untouched for unchanged rows.
- Treat DOE PDF URLs whose query slashes use different percent encoding as the same source when classifying repeat imports.

### Fixed
- Carry printed company-column headers into DOE continuation pages and replace them when a new table begins. Normalize reversed valid price endpoints, skip individual invalid or conflicting price rows while retaining valid prices, and expose cell errors with partial report status in import results and job polling.
- Extract whole DOE pump-price PDFs one page at a time, continue past independent-only pages, and reject incomplete reports before saving prices. Job polling now includes live per-report page counts, page results, and failed-page retries; usage and cost include all page responses.
- Match DOE bulk-import rows to existing city and province aliases before inserting, so repeated reports count only missing company and fuel-grade prices as added.
- Re-extract DOE PDFs on normal latest and backfill jobs to add company prices omitted by an earlier extraction, while retaining saved rows if a retry omits them.
- Include every matching DOE company when the latest report stores a city's companies under different spelling or City suffix variants, without repeating duplicate company and grade rows.
- Read the start of cross-month DOE listing ranges, such as September 29 to October 5, so bulk and city imports select the correct report week.
- Retry DOE imports when no company rows remain after a database clear, even if the server recently checked that city.
- Match DOE locality and province aliases within the same administrative area, keep Quezon City separate from Quezon province, resolve report sections from province when Geoapify omits region, and prefer saved fresh DOE rows over cached website estimates.
- Ignore identical repeated DOE PDF price rows and aggregate columns during bulk import, while reporting conflicting or invalid extracted values precisely instead of failing with a combined message.
- Report `cacheStored: false` when fuel-price research reuses a cached result.
- Read DOE pump-price listing years from visible page text so URL escapes do not make recent reports appear outdated.
- Exclude clearly out-of-range DOE notice PDFs from backfill job counts and results while retaining the PDF's extracted week as the final import check.

### Added
- Add public, database-backed fuel news with validated admin imports, stable pagination, revision history, DOE consistency checks, and forecast supersession. Add opt-in Expo news subscriptions and a persistent push outbox with retries and receipt polling, disabled until deployment configuration enables sending.
- Document the scheduled ChatGPT publishing contract and provide a secret-environment import script.
- Persist clean DOE page extractions by PDF content, extraction rules, model, and listing context, so later jobs resume missing pages without paying to re-extract successful pages. Polling exposes per-page `cached` and report `pagesCached` counts; failed pages and skipped-cell pages remain eligible for extraction.
- Accept sourceUrl-only manual DOE pump-price imports, extracting all localities and coverage dates from the PDF while preserving city/province imports.
- Include OpenAI model, token usage, and estimated USD extraction cost in DOE city import results and persisted bulk job report results, with job-level totals.
- Expose authenticated, read-only browsing of recent stored DOE company prices by city for the Fuel Prices tab.
- Serve ordered Luzon, Visayas, and Mindanao featured city prices directly from recent stored DOE rows through authenticated `GET /fuel-prices/featured`.
- Organize DOE company prices by source PDF and retain bulk import jobs, with scheduled latest-report imports, bounded historical backfills, and paginated admin price history.
- Import DOE regional pump-price PDFs into city/company/fuel-grade price ranges, expose authenticated `GET /fuel-prices/doe`, and include matching DOE rows in location research responses.
- Backfill DOE fuel-adjustment notices for an inclusive date range, including any notice week that overlaps the range, with optional historical PDF URLs and a pollable per-notice job status.

## [1.10.3] - 2026-10-02

### Added
- Import DOE weekly, company-specific fuel adjustments through an admin endpoint using a PDF extraction agent, store them in PostgreSQL, and expose an authenticated adjustment feed.
- Check configured MetroFuel Tracker and GasWatch PH city pages for fresh fuel prices before using AI web search; prefer the more recently verified source and retain its evidence in the existing cache.
- Keep direct fuel-price sources in `agents/fuel-price-sources.json` so supported sources can be enabled or prioritized without changing endpoint contracts.

### Changed
- Bump project and API version to `1.10.3`.
- Block directly checked fuel-price websites from AI fallback searches without adding them to the permanent exclusion list.

### Fixed
- Accept DOE fuel-adjustment rows with an effective date but no stated time, while preserving the date and leaving the UTC time empty.
- Search allowed fuel-price sources without a DOE-first requirement while keeping the two-call tool limit; ignore previously cached unavailable results so they cannot suppress research.
- Block excluded domains at the web-search tool and reduce returned search context.
- Count paid web-search actions separately from page opens/finds in cost estimates and diagnostics.
- Exclude Zigwheels fuel-price evidence from AI research, reject new results citing it, and skip existing affected cache entries in research, feed, and history responses.
- Keep excluded source names and domains in `agents/excluded-fuel-price-sources.json`, shared by research instructions and backend validation.

## [1.10.2] - 2026-09-29

### Changed
- Bump project and API version to `1.10.2`. No database schema changes are required.

### Removed
- Remove obsolete game-testing `GET /player/data` and `PATCH /player/data` routes from the API, route registry, rate limiting, and Worker allowlist.
- Stop creating game player-state rows on guest login. Existing database tables and data remain intact; no schema migration is required.

## [1.10.1] - 2026-09-28

### Added
- Add a secret-authenticated Cloudflare Worker proxy that forwards the Cloudflare-observed client IP to Render.

### Changed
- Trust the Worker's client-IP header only when its shared secret is valid, preserving per-client rate limits without weakening direct Render forwarding.
- Restrict the Worker to registered public API method/route pairs, block admin routes, strip caller-supplied forwarding headers, and prevent API response caching.
- Bump project and API version to `1.10.1`. No database schema changes are required.

## [1.10.0] - 2026-09-26

### Added
- Add explicit browser CSRF, status, guest-login/resume, and logout endpoints under `/auth/browser`.
- Support browser access cookies on all protected player, fuel-price, and AI endpoints, while retaining native bearer-header authentication.
- Issue host-only Secure, HttpOnly, SameSite=Strict cookies; scope the long-lived guest credential to `/auth/browser` and exclude auth secrets from browser JSON responses.
- Add repeatable integration checks for native/browser authentication, expiry, CSRF, logout, and shared login limits.

### Changed
- Require antiforgery validation and same-origin HTTPS for browser login/resume, logout, and cookie-authenticated mutations.
- Share guest-login cooldowns and rolling IP limits between native and browser routes.
- Keep guest credentials on logout and expose a signed-out browser state so reloads require explicit re-login.
- Reject unknown, duplicate, and malformed login properties; mark authentication and protected responses as non-cacheable.
- Bump project and API version to `1.10.0`. No database schema changes are required.

## [1.9.10] - 2026-09-26

### Added
- Add authenticated `GET /fuel-prices` for up to ten latest area estimates from the database, with current city/province/region matching and a general-feed fallback.
- Add authenticated `GET /fuel-prices/history` for dated snapshots of one area already stored in the fuel-price cache.

### Changed
- Bump project and API version to `1.9.10`.

## [1.9.9] - 2026-09-17

### Changed
- Restructure the repository as the GasPriceApp monorepo and relocate the backend project under `GasPriceBackend/` without changing backend behavior.
- Bump project and API version to `1.9.9`.

## [1.9.8] - 2026-09-15

### Fixed
- Search Geoapify's city first, then fall back to its province and region when price evidence is unavailable; accept locations without a province when another area is present.

### Changed
- Limit fuel-price research to two requested web-search tool calls and log response IDs, search-call statuses, and source domains for diagnosing unavailable results.
- Bump project and API version to `1.9.8`.

## [1.9.7] - 2026-09-15

### Fixed
- Accept Geoapify results without a region when a Philippine province is present, skipping regional cache lookup and AI fallback rather than rejecting valid coordinates.
- Normalize Geoapify's `National Capital District` state to Metro Manila and National Capital Region for NCR cache lookups.

### Changed
- Bump project and API version to `1.9.7`.

## [1.9.6] - 2026-09-15

### Added
- Reverse-geocode fuel-price coordinates through Geoapify using `GEOAPIFY_API_KEY`, retaining Philippine city or municipality, province, and region names.
- Add region metadata to fuel-price cache entries and allow explicitly regional price evidence as a third cache scope.

### Changed
- Accept only latitude and longitude in authenticated fuel-price request bodies; resolve location server-side before city, province, and region cache lookup or AI research.
- Return each caller's own coordinates and reverse-geocoded location even when prices come from a shared cache entry.
- Include OpenStreetMap and Geoapify attribution with the resolved location.
- Bump project and API version to `1.9.6`.

## [1.9.5] - 2026-09-15

### Changed
- Require fuel-price evidence to have an exact date no more than seven days old, fall back from stale city evidence to the province, and expire cached results by both the Tuesday 6:00 AM refresh and the evidence-age limit.
- Allow a third fuel-price web-search call when the provincial fallback needs additional research.
- Bump project and API version to `1.9.5`.

## [1.9.4] - 2026-09-15

### Added
- Track how many responses are served from each fuel-price cache record.

### Changed
- Bump project and API version to `1.9.4`.

## [1.9.3] - 2026-09-15

### Added
- Cache usable AI fuel-price responses by city and province, retaining cache history while refreshing entries after seven days or the next Tuesday at 6:00 AM Philippine time.
- Report cache provenance and freshness timestamps in fuel-price responses.

### Changed
- Require `province` and accept nullable `city` in fuel-price requests so cache lookups can happen before AI research.
- Allow province-only requests to reuse the newest fresh city-level cache entry from that province when no province-level entry is available.
- Bump project and API version to `1.9.3`.

## [1.9.2] - 2026-09-14

### Changed
- Apply a government-to-fuel-company-to-aggregator source waterfall to AI fuel-price research and report the selected source tier.
- Bump project and API version to `1.9.2`.

## [1.9.1] - 2026-09-14

### Changed
- Limit fuel-price AI research to at most two web-search calls per request.
- Bump project and API version to `1.9.1`.

## [1.9.0] - 2026-09-14

### Changed
- Resolve fuel-price coordinates to a city and province, search city prices before falling back to province prices, and remove radius and station-distance behavior.
- Standardize estimates as diesel, regular gasoline (91 octane), and premium gasoline (95 octane), using null ranges when unavailable.
- Include cached-token usage and an estimated USD cost breakdown for fuel-price AI requests.
- Shorten fuel-price AI instructions and reduce output and web-search limits to lower token usage.
- Bump project and API version to `1.9.0`.

## [1.8.11] - 2026-09-14

### Changed
- Replace coordinate-, radius-, and station-based AI fuel-price research with city-to-national estimates and an unavailable fallback.
- Redefine the fuel-price agent as a web-research fallback for the future trusted-source-first backend pipeline.
- Bump project and API version to `1.8.11`.

## [1.8.10] - 2026-09-14

### Fixed
- Preserve verified nearby fuel stations when expanding a search to a larger radius, begin every search with a focused inner-area pass, and exclude out-of-radius stations from exact station results.

### Changed
- Bump project and API version to `1.8.10`.

## [1.8.9] - 2026-09-13

### Added
- Add authenticated `POST /ai/fuel-prices` for researched Philippine fuel prices by latitude, longitude, and search radius, using the dedicated fuel-price agent and structured JSON output.

### Changed
- Bump project and API version to `1.8.9`.

## [1.8.8] - 2026-09-13

### Added
- Enable live web search for time-sensitive AI chat questions, capped at three tool calls per response, and return cited source links with each response.

### Changed
- Bump project and API version to `1.8.8`.

## [1.8.7] - 2026-09-11

### Changed
- Replace the guest-login hourly and per-minute limits with a single limit of 10 attempts per client IP in any rolling five-minute window; retain the one-second cooldown.
- Bump project and API version to `1.8.7`.

## [1.8.6] - 2026-09-11

### Added
- Add authenticated `POST /ai/chat` for one-shot, text-only questions through the OpenAI Responses API, with strict request validation, bounded output, disabled response storage, and token-usage reporting.

### Changed
- Apply a five-second per-client-IP cooldown to `POST /ai/chat` to limit AI usage costs.
- Bump project and API version to `1.8.6`.

## [1.8.5] - 2026-09-08

### Changed
- Bump project and API version to `1.8.5`.
- Rename the installation-scoped `DeviceId` contract to `AppInstanceId`, including the `X-App-Instance-Id` request header, `appInstanceId` login-response property, `app_instance_id` cookie, and persisted database columns.
- Require app-instance IDs to be UUID v4 values in canonical `8-4-4-4-12` form. Valid uppercase input is normalized to lowercase; malformed IDs now return `400 Bad Request` on login and authenticated player endpoints.
- Existing non-UUID device identifiers are no longer accepted by public authentication endpoints.

## [1.8.4] - 2026-09-03

### Changed
- Bump project and API version to `1.8.4`.
- Temporarily reduce the guest-login hourly limit from 30 to 10 attempts per client IP for testing; retain the 5-per-minute limit and one-second cooldown.

### Fixed
- Accept edge-supplied client IPs through IPv4 and IPv6 loopback proxies on Render public web services, so a local ingress proxy does not leave guest records and rate limits using `127.0.0.1` or `::1`. Direct local development requests still ignore forwarding headers by default.

## [1.8.3] - 2026-09-03

### Changed
- Bump project and API version to `1.8.3`.

### Fixed
- Resolve client IPs on Render public web services using the edge-supplied `CF-Connecting-IP` header, so guest records and rate limits use the client address instead of changing internal proxy addresses.
- Restrict forwarded-header trust to configured proxies (Render defaults to its private `10.0.0.0/8` ingress network); direct local requests ignore forwarding headers. Normalize IPv4-mapped IPv6 addresses before saving them.

## [1.8.2] - 2026-09-03

### Added
- Limit guest login to configurable rolling windows of 5 attempts per minute and 30 per hour per client IP, in addition to the existing one-second cooldown. Changing device headers or cookies does not reset these limits; excess requests return `429` with `Retry-After`.
- Return `lastLoginAt` in authenticated `GET /auth/status` responses, using the UTC timestamp saved on the most recent successful guest login.

### Changed
- Bump project and API version to `1.8.2`.
- Rename `token` to `accessToken` in `POST /auth/guest/login` responses; clients must read the new field name.
- Replace the login response's hardcoded `tokenType` string with a string-serialized enum supporting `Guest`, `Email`, `Gmail`, and `AppleId`. Guest login now returns `"Guest"` instead of `"guest"`.

### Fixed
- Share rate-limit buckets across route casing and trailing-slash variants, and IPv4/IPv4-mapped IPv6 representations.

## [1.8.0] - 2026-09-03

### Added
- Add authenticated `PATCH /player/profile` for changing a guest player's name.

### Changed
- Use `playerName` from `POST /auth/guest/login` only when creating a guest account; subsequent logins preserve the existing name.
- Clients that previously renamed players during login must send `PATCH /player/profile` with a JSON `playerName`, `Authorization: Bearer <access-token>`, and `X-Device-Id` instead.
- Bump project and API version to `1.8.0`.

### Fixed
- Resolve committed merge conflicts in authentication code and the changelog.

### Removed
- Remove the unused `session_active` cookie from guest login and logout responses.

## [1.7.0] - 2026-09-02

### Added
- Issue a one-time, 256-bit random guest credential for new guest accounts and return a one-hour access-token expiration timestamp.
- Allow existing guests to securely upgrade by presenting their previous bearer token once.

### Changed
- Require `X-Guest-Credential` when logging into an existing upgraded guest account.
- Replace deterministic device-derived bearer tokens with random access tokens and store only credential and access-token SHA-256 hashes.
- Revoke access tokens on logout and reject expired tokens on authenticated endpoints.
- Bump project and API version to `1.7.0`.

## [1.6.6] - 2026-09-02

### Added
- Add protected `GET /admin/changelog` for retrieving this changelog as Markdown.

### Changed
- Bump project and API version to `1.6.6`.

## [1.6.5] - 2026-08-22

### Added
- Persist guest login state and return `isLoggedIn` from guest login, authentication status, and logout responses.

### Changed
- Require valid player credentials to log out and reject player-data access after logout.
- Bump project and API version to `1.6.5`.

## [1.6.4] - 2026-08-22

### Added
- Add `accountType` and guest account `createdAt` to successful `GET /auth/status` responses.
- Add guest account `createdAt` and `isNewAccount` to `POST /auth/guest/login` responses.

### Changed
- Bump project and API version to `1.6.4`.

## [1.6.3] - 2026-08-13

### Removed
- Remove the legacy `POST /login` and `POST /logout` aliases; clients must use `POST /auth/guest/login` and `POST /auth/logout`.

### Changed
- Bump project and API version to `1.6.3`.

## [1.6.2] - 2026-08-04

### Changed
- Change ping endpoint  `1.6.2`.

## [1.6.1] - 2026-07-21

### Added
- Add server processing time in milliseconds to the `GET /ping` response.

### Changed
- Bump project and API version to `1.6.1`.

## [1.6.0] - 2026-06-26

### Added
- Add canonical guest auth routes: `POST /auth/guest/login` and `POST /auth/logout`.
- Add canonical admin server lifecycle routes: `GET /admin/server/status`, `POST /admin/server/start`, `POST /admin/server/stop`, and `POST /admin/server/restart`.
- Add protected `GET /admin/routes` for listing admin-only endpoints.

### Changed
- Keep `POST /login`, `POST /logout`, `POST /admin/start`, `POST /admin/stop`, and `POST /admin/restart` as legacy compatibility aliases.
- Mark legacy aliases in route registry responses.
- Centralize route names in `ApiRoutes` and include the new auth endpoints in rate limiting.
- Bump project and API version to `1.6.0`.

## [1.5.2] - 2026-06-25

### Added
- Add `GET /auth/status` to check whether the current device id already has a guest login, returning `hasGuestLogin`, `playerName`, and `playerId`.

### Changed
- List `/auth/status` in the public route registry.
- Bump project and API version to `1.5.2`.

## [1.5.1] - 2026-06-25

### Changed
- Require `X-Device-Id` alongside `Authorization: Bearer <token>` for `/player/data` reads and updates.
- Validate that the provided token and device id belong to the same guest before returning or patching player data.
- Bump project and API version to `1.5.1`.

## [1.5.0] - 2026-06-24

### Added
- Add hybrid `player_data` persistence for gameplay state, including health, money, JSONB position, JSONB inventory, and JSONB extra data.
- Add token-authenticated `GET /player/data` and `PATCH /player/data` routes for player-owned save data.
- Create missing player data on login and backfill existing guests through the `AddPlayerData` EF Core migration.
- Index guest tokens for player route authentication and player data `player_id` for stable lookup.

### Changed
- Bump project and API version to `1.5.0`.

## [1.4.0] - 2026-06-24

### Added
- Add `player_name` persistence for guest accounts, including a unique database index and migration backfill for existing records.
- Accept optional `playerName` in `POST /login` request bodies and return the saved `playerName` in login responses.
- Generate unique fallback names in the `Player ####` format when no player name is provided.

### Changed
- Validate player names by trimming input, limiting names to 24 characters, allowing normal special/non-English characters, and blocking control characters.
- Reorder the `guests` table so `player_id` and `player_name` appear next to `token`.
- Bump project and API version to `1.4.0`.

## [1.3.0] - 2026-06-24

### Added
- Add a display-safe numeric `player_id` for guest accounts, persisted with a unique database index and backfilled through the `AddPlayerId` EF Core migration.
- Return `playerId` from `POST /login` responses alongside the guest device id and token.
- Add a local Docker Compose stack for the API and PostgreSQL.

### Changed
- Update Docker runtime defaults to use `PORT=8080`, expose port `8080`, and let the app bind from the runtime port setting.
- Add startup diagnostics around app building, database migration, and port binding.
- Bump project and API version to `1.3.0`.

## [1.2.9] - 2026-06-23

### Changed
- Reduce all rate limit cooldowns to 1 second for a smoother local and API testing experience.
- Remove obsolete PostgreSQL `TrustServerCertificate` configuration while keeping TLS required for Render database connections.
- Bump project and API version to `1.2.9`.

### Fixed
- Run rate limiting before admin authentication so failed `/admin/*` attempts are throttled.

## [1.1.0] - 2026-02-13

### Added
- Admin authentication middleware
- Rate limiting middleware
- Custom 404 fallback response
- Structured ApiResponse wrapper
- InstanceId in all responses
- ErrorCodes class

### Improved
- Response consistency across endpoints
- Server state handling

### Fixed
- Nullable warnings in ApiResponse
- Minor status logic adjustments

## [1.2.0] - 2026-02-14

### Added
- Start implement versioning
- 404 rate limiting
- Changelog file

## [1.2.1] - 2026-02-18

### Fixed
-  Prevent unbounded dictionary growth in rate limit middleware

## [1.2.2] - 2026-02-18

### Added
-  Health check endpoint

## [1.2.3] - 2026-02-19

### Added
-  Include health, info, and routes in public routes

## [1.2.4] - 2026-02-19

### Added
- .gitignore and .dockerignore

### Changed
- Update Dockerfile to target .NET 10

## [1.2.5] - 2026-06-20

### Added
- Server lifecycle tracking on `/status`: `startedAt` timestamp, `uptimeSeconds`, and human-readable `uptime`
- `/admin/start` now records the start time; `/admin/stop` clears it
- `/admin/restart` endpoint: sets status to running and resets the start time
- Lifecycle history on `/status`: `lastStartedAt`, `lastStoppedAt`, and `restartCount`
- Cumulative `totalUptimeSeconds` / `totalUptime` across all start/stop sessions

### Changed
- Server status is now a typed enum serialized as `Running` / `Stopped` (was loose `start` / `stop` / `stopped` strings)
- `/health` uses a dedicated response model, decoupled from the lifecycle status

## [1.2.6] - 2026-06-20

### Added
- Guest login: `POST /login` issues a deterministic per-device token, `POST /logout` ends the session
- Device identity resolved from the `X-Device-Id` header, a `device_id` cookie, or a server-minted GUID (set as a cookie) when neither is present
- `/login` reports `already_logged_in` while a session is active and `guest_login` otherwise, tracked via a `session_active` cookie that `/logout` clears
- Session is independent per device, and the token stays the same across logout/login (the `device_id` cookie persists; only the session marker is cleared)
- `AuthService` (HMAC-SHA256 over the device id, keyed by `AUTH_SECRET`) in `Auth.cs`
- `/login` and `/logout` listed in the public route registry

## [1.2.7] - 2026-06-21

### Added
- PostgreSQL persistence for guests via EF Core + Npgsql (`Guest` entity, `AppDbContext`, initial `InitGuests` migration)
- `/login` upserts a guest row and records `ip_address`, `user_agent`, best-effort `device_type`, `last_login_at`, and `login_count`
- `/logout` records `last_logout_at` and `logout_count`
- Connection string resolved from `DATABASE_URL`, then `ConnectionStrings:Postgres`, then a local Homebrew default
- Pending migrations are applied automatically on startup
- Forwarded-headers support so the real client IP is captured behind a proxy (e.g. Render)
- TLS for managed Postgres: `DATABASE_URL` connections use `SslMode=Require` with `TrustServerCertificate` so they work on Render

## [1.2.8] - 2026-06-22

### Added
- `version` field on `/info`

### Changed
- Centralize the API version in a single `APIVersion.Version` constant; `/status`, `/health`, and `/info` all read from it
- Update developer contact email

### Fixed
- Display actual message in message field instead of InstanceID
