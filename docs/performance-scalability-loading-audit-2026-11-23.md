# Performance, scalability, and loading-state audit

**23 November 2026 · Source commit `c55a7d4`**

The browser pass covers all 52 Next.js page routes, including 23 Platform routes, 13 Partner routes, 11 authentication routes, and five public routes. The audit also covers list queries, background refresh, shared layouts, assets, live updates, and the resource limits in the Docker deployment.

## Findings and priorities

The deployment priorities below reflect the effect of each finding on a shared host and the evidence collected locally. Browser measurements are lab observations on one machine. API concurrency refers to simultaneous requests from the synthetic driver. It cannot be converted into a supported number of users or a capacity guarantee for the production host.

| Priority | Finding | Effect and proposed fix |
| --- | --- | --- |
| **High** | Shared workspace refresh uses list routes for counters | The Platform shell fetches notifications, submitted bookings, restoration requests, disputes, Wallet queue and Chat data even on pages that do not use those lists. The shell refreshes counters on focus, visibility changes and a 45-second timer. The submitted route still performs list work with a page size of one. Give the shell a permission-scoped summary, deduplicate refreshes and use the existing live signals for invalidation. Measure active-tab and idle-tab request rates together. [Workspace shell](../apps/web/components/workspace-shell.tsx#L74) · [Booking list query](../apps/api/src/modules/bookings/booking-lifecycle.service.ts#L122) |
| **High** | General search slows as booking history grows | There is a fast path and reserved capacity for exact booking references and UUIDs. Broad text search ranks across records and joined text, so the first page can remain expensive even though the response is bounded. Keep the reference fast path. Use query plans for representative broad, tenant-scoped and common-term searches before changing indexes or moving search data into a projection. [Search service](../apps/api/src/modules/search/search.service.ts#L37) · [Search route](../apps/api/src/modules/search/search.routes.ts#L17) |
| **High** | Reports reprocess matching Bookings on each request | Financial report balances already use daily projections. Operational counts still read Bookings in batches of 500 and recalculate cancellation categories. Each report can compete with interactive requests for the default five-connection pool. Move the grouping into SQL with the same status and cancellation rules, or maintain an incremental projection if query measurements justify one. Keep the date and permission filters and compare against the authoritative results. [Report service](../apps/api/src/modules/reports/report.service.ts#L29) · [Report rate limit](../apps/api/src/modules/reports/report.routes.ts#L58) |
| **High** | Error and empty result states can appear together | The injected `503` appeared alongside “No financial activity recorded yet” on Partner Finance, “No statements found matching the criteria” on both Statement views, and “No disputes found” on both Dispute views. Analogous messages appeared on some management lists, including Partner Groups and Booking Tags. An operator can mistake failed data for an empty result. Render dataset errors as separate states, keep previously loaded rows when possible, and expose targeted Retry. [Finance activity empty state](../apps/web/components/finance-workspace.tsx#L2518) · [Statement list empty state](../apps/web/components/statement-workspace.tsx#L4560) |
| **High** | A shared layout can delay access to its page loading boundary | The Platform and Partner layouts wait for session validation, access, and an applicable security-policy or partner-access check before rendering the workspace. The internal client has a retry deadline of up to 15 seconds per read. Delays in these dependencies can affect every page in a workspace. Put fast, non-sensitive feedback above the async gate. Reuse reads inside a render, distinguish transient failures from access denial, and keep permissions enforced before rendering protected content. [Platform layout](../apps/web/app/(workspace)/layout.tsx) · [Partner layout](../apps/web/app/(partner-workspace)/partner/layout.tsx) · [Internal read retries](../apps/web/lib/internal-api-read.ts#L61) · [Next.js streaming guidance](https://nextjs.org/docs/app/getting-started/fetching-data#streaming) |
| **High for Arabic** | The shared translation bootstrap sends a much larger HTML document | Across six paired phone-profile routes, Arabic navigations transferred **113–121 KiB** of HTML compared with **14–23 KiB** in English. Decoded HTML increased by roughly **339–346 KiB** per route. The shared server localization fetch already caches the versioned dictionary, and the root passes that dictionary into the client provider in the initial document. Ship a small route or shared-shell message subset up front and load the remaining dictionary through the versioned path. Check current SSR, RTL, locale switching and hydration behavior after moving this boundary. [Root provider](../apps/web/app/layout.tsx) · [Localization fetch](../apps/web/lib/localization-server.ts#L9) · [Client provider](../apps/web/components/localization-provider.tsx#L98) |
| **High** | Several high-use pages have expensive mobile loading or unstable layout | The heaviest initial JavaScript in this run was Bookings (roughly 518–524 KiB transferred). Finance, Statements, Wallet and Disputes also ship substantial client work. A number of priority pages had late LCP or visible layout movement on the mobile profile. Load the initial tab and visible controls first. Defer editors, large overlays, inactive views and preview code until needed. Use placeholders with the same geometry as the final content, and preserve data during background refresh. [Booking workspace](../apps/web/components/booking-draft-workspace.tsx) · [Finance workspace](../apps/web/components/finance-workspace.tsx) · [Wallet workspace](../apps/web/components/wallet-workspace.tsx) |
| **High on the shared host** | Disk and CPU budgets need a deployment measurement | The shared Compose file configures 3 GiB of ongoing service memory limits, plus a temporary 512 MiB migration limit. The sustained service CPU caps add up to 3.5 vCPU, so a 2-vCPU host must share CPU when API, web, PostgreSQL and worker are all busy. The private-file default quota is 50 GiB and the minimum free-space guard is 10 GiB. On the 25 GB shared disk shown in the deployment discussion, the free-space guard can reject new uploads before the logical quota is reached. Include the existing sites, Docker images, PostgreSQL, backups and the image cache in the measured disk and memory budget. [Compose](../deploy/compose.production.yaml) · [API storage limits](../deploy/api.env.example#L28) · [Capacity check](../scripts/deployment-capacity-check.mjs) |
| **Medium** | Public catalog response size is bounded while index builds still scale with the catalog | The initial response returns 12 cards by default. A cold index enumerates the published catalog in batches of 100 inside a repeatable-read transaction. The process-local cache has a 60-second TTL and eight-locale cap. Warm filters still scan the cards and some sorts process all matches. Separate refresh from the hot request path or use an indexed materialized card/price projection once measured volume calls for it. Preserve full-catalog filters and current price rules. [Public browse implementation](../apps/api/src/modules/catalog/public-catalog-browse.ts#L30) · [Public page timeouts](../apps/web/lib/public-catalog.ts#L117) |
| **Medium** | Wallet, Finance and Statement work is bounded in several places but can pile up | The deployed design already has paged ledger rows, daily totals, and incremental dues. A cold dues replay still reads ledger history before a projection exists. Finance refresh chains, statement summary SQL, PDFs/exports and browser download paths deserve separate queue and latency budgets. Defer inactive endpoints and show an explicit progress or retry state for exports and evidence transfers. Track cold replay, contention and worker age separately. [Dues replay](../apps/api/src/modules/finance/partner-payment-terms.service.ts#L328) · [Finance refresh](../apps/web/components/finance-workspace.tsx#L968) · [Statement detail SQL](../apps/api/src/modules/finance/statement-page-sql.ts#L22) · [PDF renderer](../apps/api/src/modules/documents/pdf-renderer.ts#L27) |
| **Medium** | A paged Readiness screen can still scan historical Bookings | The service pulls lightweight evidence for all eligible confirmed bookings in batches of 1,000, builds a digest and then hydrates only relevant candidates. This reduces hydration cost and retains legacy handling. The scan still grows with confirmed history even for a small current-period view. Plan a date-scoped query and a separate indexed legacy/exception path, with regression tests for frozen deadlines and cursor validity. [Readiness dashboard scan](../apps/api/src/modules/bookings/booking-readiness-dashboard.service.ts#L86) |
| **Medium** | Loading feedback is inconsistent across routes and assistive technologies | Twenty-two pages inherit a loading boundary rather than owning one. That is reasonable for simple redirects or short forms. Chat, Team, Wallet, Readiness and Email Center inherit a dashboard-shaped fallback for workspaces with different layouts. Shared table, form and dashboard placeholders have no loading announcement built into their wrapper. Use the accessible `TabLoadingSkeleton` convention across route placeholders, make busy and stale states distinguishable, and check both the skeleton and final layout at phone widths. [Page skeletons](../apps/web/components/ui/page-skeletons.tsx) · [Accessible tab skeleton](../apps/web/components/tab-loading-skeleton.tsx#L69) |
| **Medium** | Shared root work adds cost on every page | The root layout runs a whole-document MutationObserver that watches attribute changes and scans descendants of added nodes. It tries to clean up attributes injected by external browser extensions. The same layout also retrieves localization metadata before delivering its shell. Catalog content already uses a versioned cache. Profile the observer in the browser and remove it or tightly scope it if app behavior allows. Keep locale selection accurate and cost it separately for Arabic and English. [Root layout](../apps/web/app/layout.tsx) · [Server localization](../apps/web/lib/localization-server.ts#L9) |
| **Medium** | Public and auth imagery needs device-specific budgets | Login, registration and two-factor use a direct external 2,000-pixel image. The public landing page requests a third-party hero video when animation is enabled. It already pauses off-screen and honors reduced motion and save-data conditions. Use responsive local images where possible and measure the actual LCP element, image loading priority, cache hit and mobile bytes with the production network enabled. [Login](../apps/web/app/(auth)/login/page.tsx#L11) · [Hero video](../apps/web/components/hero-video.tsx#L117) · [Public scroll provider](../apps/web/components/smooth-scroll-provider.tsx) |
| **Medium** | Capacity and regression instrumentation has gaps | API request logs, per-process duration buckets, operation counts and job state are available. They do not establish real-user LCP, INP or CLS by route, or live resource headroom. The checked-in benchmark also uses `/api/platform/bookings/approvals`, which returned `404` in every run. The UI uses `/api/platform/bookings/submitted` with `queue=1`; the corrected local test measured that path. Fix the benchmark, record p95 per operation, and capture real-user vitals by device before treating the lab results as launch capacity. [Benchmark routes](../apps/api/src/scripts/performance-check.ts#L116) · [Approval fetch](../apps/web/components/approval-queue-workspace.tsx#L351) · [API metrics](../apps/api/src/process-metrics.ts) · [Web Vitals](https://web.dev/articles/vitals) |

## Scope and method

- The route inventory comes from all `page.tsx` entries under `apps/web/app`. It includes deep links to a real synthetic Product, Partner and public tour. `/pickups`, `/products/[productId]` and `/forgot-password` are aliases. A redirect should end at the current destination. Auth pages used the appropriate anonymous, synthetic Platform Admin or temporary-password staff state. Invitation and voucher verification entries used safe missing or invalid data for their route render.
- The browser used Chromium, a fresh browser context for each route and the production Next.js build, with a local API at the same source revision and a disposable PostgreSQL database with the checked-in migrations. The browser relay used loopback. Direct external images and other third-party browser requests were recorded and blocked. The public sample catalog was small, and some synthetic tour covers used the media error placeholder. The booking-volume and image-size checks use separate fixtures.
- The mobile profile used a 390 × 844 viewport, 1.6 Mbps downstream, 0.75 Mbps upstream, 150 ms configured latency, and 4× CPU slowdown. The desktop profile used 1440 × 900 with no artificial throttling. Startup JS transfer comes from browser resource timing for observed Next.js scripts. A single capture per route is directional. Repeat runs cover the outliers below.
- The local LCP and CLS figures are collected in a short observation window. INP requires real interactions over a page visit, and this audit did not calculate it. The Web Vitals field targets are LCP at most 2.5 s, INP at most 200 ms, and CLS at most 0.1 for the 75th percentile of visits. [Google Web Vitals](https://web.dev/articles/vitals)
- Fault checks temporarily delayed or returned HTTP `503` for selected reads on the **local** API relay. A route with no matched request in a fault probe needs the applicable filter, tab, token or interaction before that state can be evaluated. A status mark in the harness indicates a visible DOM landmark, `aria-busy`, or live region during the sample. It does not measure the behavior of a specific screen reader.
- The API load driver used direct loopback calls and a five-connection request pool. The browser, worker, live mail and production proxy were outside the API benchmark. The real Droplet and its five existing sites were outside this audit. Media optimization, retained browser state, exports and concurrent uploads will have different costs with customer data and production traffic.

## API scalability measurements

The corrected run used **1,000 tours, 10,000 bookings and about 100,000 ledger movements** for a synthetic tenant. It sent 24 calls per route at each concurrency level, or **864 completed requests in total**, with zero HTTP or transport errors. The date filter for Reports includes the seeded Bookings. The benchmark used the paged Search GET handler for both text and exact UUID lookups. Browser search sends POST to the same service, and the browser probes exercise that path. `DB operations` measures Prisma operations as recorded by the application's request instrumentation. The samples are too small for a stable p99.

| Endpoint or operation | p95 at concurrency 1 | p95 at 10 | p95 at 50 | Typical DB operations at concurrency 1 |
| --- | ---: | ---: | ---: | ---: |
| Platform Overview | 58 ms | 216 ms | 713 ms | 21 |
| Platform Booking list, 50 rows | 63 ms | 287 ms | 1,157 ms | 10 |
| Pickup Desk | 28 ms | 212 ms | 829 ms | 9 |
| Ledger page | 75 ms | 255 ms | 925 ms | 6 |
| Platform Catalog | 29 ms | 232 ms | 813 ms | 11 |
| Approval Queue, 25 rows | 49 ms | 252 ms | 1,000 ms | 8 |
| Platform Reports | 322 ms | 905 ms | 4,514 ms | 75 |
| Broad Search | 808 ms | 1,188 ms | 1,537 ms | 6 |
| Booking UUID Search | 27 ms | 142 ms | 614 ms | 5 |
| Public Catalog browse | 16 ms | 182 ms | 731 ms | 3 |
| Language metadata | 13 ms | 101 ms | 554 ms | 6 |
| Partner Catalog | 47 ms | 334 ms | 1,697 ms | 13 |

Observed mixed throughput was **10.2, 40.9 and 43.3 requests/s** at concurrency 1, 10 and 50. Increasing concurrency fivefold from 10 to 50 added about 6% throughput while several routes accumulated much longer waits. That is evidence of saturation in this local workload. Sampled API process RSS at the end of each run was 550–615 MiB, including this benchmark process's fixture and measurement work. Production container peaks require separate measurement.

The first synthetic dues replay took **232 ms at 10,000 ledger rows** and **2.15 s at 100,000**. Warm reads were about **3 ms** on both datasets. One new ledger entry took **35 ms** to pick up on the smaller fixture and **163 ms** on the larger fixture. These were first-run observations for one tenant. They illustrate why warm-only dashboards can understate the impact of a missing or invalidated projection.

The original benchmark recorded `404` for the stale Approval endpoint and `429` after repeated Report calls from one synthetic actor ran past the route's 30-request budget. The corrected runs used the live Approval path and 24 Report calls per run. Keep the rate limit as a distinct test and verify how the UI presents `Retry-After` when it occurs.

On the large fixture, `EXPLAIN (ANALYZE, BUFFERS)` measured the simplified Booking and Ledger first-page SQL at **0.14 ms and 0.10 ms** with 50 returned rows each. A raw closing-balance aggregation took **45.8 ms** and touched 2,316 shared hit blocks. The equivalent daily-projection aggregation took **0.19 ms** and touched 11. The isolated guest-name lookup took **0.27 ms**, while the full search HTTP path had an **808 ms** p95 even at concurrency 1. These query probes show that the basic lookups and projections are already doing useful work. Profile full filter composition, ranking, enrichment and queued work before adding indexes indiscriminately.

## Existing scale safeguards verified on this source

- The release verification exercised a 1,000-tour catalog while returning 12 landing cards, paged a 300-movement statement and retained all movements in CSV, and ran API coverage for bounded large Chat inboxes. These checks establish the intended functional limits. They are separate from the timing runs above. [Performance browser specification](../e2e/performance.spec.mjs) · [Chat volume test](../apps/api/src/modules/chat/chat-inbox-volume.integration.test.ts)
- Financial volume tests exercised a 5,001-source monthly close and checked the single settlement outcome. The deadline backlog test processed 1,500 warning records without duplicate warnings under its synthetic scenario. These tests cover work that a page-only benchmark does not exercise. [Monthly close volume test](../apps/api/src/modules/finance/monthly-close-volume.integration.test.ts) · [Readiness backlog test](../apps/api/src/modules/bookings/booking-deadline-backlog.integration.test.ts)
- Live notifications share a PostgreSQL listener in each API process. The stream has per-user leases across replicas and a six-stream limit per user. Keep that shared enforcement when scaling API replicas. The approximate default database budget is ten connections per API replica and up to eighteen for the separate job worker, plus reserves for administration and migrations. [Live stream](../apps/api/src/modules/notifications/notification-stream.ts#L296) · [Connection budget](performance-operations.md#connection-budget)
- Buffered private file routes share two transfers per API process. The browser keeps a separate local queue. PDF rendering has its own two-slot renderer and bounded waiting. Exercise both at once with interactive reads in Linux staging. Cursor-based lists can scale well while these queues still become the limiting factor. [Private transfer budget](../apps/api/src/buffered-document-transfer.ts) · [PDF renderer](../apps/api/src/modules/documents/pdf-renderer.ts#L27)

## Page-by-page browser coverage

All 52 entry routes resolved to the expected page or alias destination and returned HTTP `200` on the final document. No uncaught browser exceptions were recorded across these desktop probes. The Staff Invitation `400` belongs to the intentional missing-token branch. The route matrix lists the nearest local versus inherited loading boundary. The measured desktop `LCP` is the last entry seen in the lab observation window.

### Platform pages

| Route | Loading boundary | TTFB / LCP (ms) | Initial JS (KiB) | Coverage and performance notes |
| --- | --- | ---: | ---: | --- |
| `/` | Route | 329 / 856 | 384 | Overview counters and operation summary. Refresh has a local error and Retry. |
| `/approvals` | Route | 45 / 504 | 458 | Queue, restoration requests and dashboard counters. Queue and row detail load separately. |
| `/audit` | Route | 48 / 884 | 392 | Date, actor and event filters. Paged results and cancellable reads. |
| `/booking-tags` | Route | 41 / 480 | 376 | Paged tag manager. Dependent selectors also use its compact lookup. |
| `/bookings` | Route | 48 / 856 | 518 | Separate list and summary calls. Lazy reservation dialog and visible retry. |
| `/chat` | Inherited | 34 / 440 | 372 | The workspace shell opens the inbox and current conversation. Chat list and older history are bounded. |
| `/disputes` | Route | 42 / 204 | 457 | Paged cases, count summaries and a separate detail/attachment view. See the empty-state finding. |
| `/email-center` | Inherited | 32 / 816 | 386 | Delivery status, queue list and explicit preview reads. Check progress independently for preview and list. |
| `/finance` | Route | 41 / 460 | 469 | Separate selected-Partner balances, activity, due balance and payment terms. Enter the Partner filter to exercise the heavier view. |
| `/notifications` | Route | 47 / 748 | 382 | Inbox, unread counts and preference paths. The global live stream also refreshes counters. |
| `/partner-groups` | Route | 36 / 768 | 399 | Paged groups and member lists. Selection-dependent member fetching. |
| `/partners` | Route | 29 / 836 | 405 | Paged directory with total and status counts. The sidebar summary is loaded separately. |
| `/partners/[partnerId]` | Route | 31 / 516 | 395 | Selected company, operators, currency requests and invitations. Largest measured initial call count in the desktop pass. |
| `/pickups` | Route | 37 / 152 | 518 | Redirects to the pickups tab inside `/bookings`. Pickup query is paged. |
| `/products` | Route | 34 / 864 | 398 | Paged tours and categories. Editor, categories and pricing tools are lazy-loaded modules. |
| `/products/[productId]` | Inherited | 135 / 940 | 509 | Redirects to `/products?productId=…` and opens the editor. Follow-up waited for the redirected page and dialog. |
| `/readiness` | Inherited | 31 / 772 | 381 | Bounded response and separate Partner/Tour lookups. The server still scans confirmed history. |
| `/reports` | Route | 34 / 492 | 383 | Date and Partner filters and a separate export action. Heaviest measured backend route under mixed load. |
| `/search` | Route | 41 / 760 | 375 | Initial prompt, debounced query and paged results. See the direct API search benchmark. |
| `/settings` | Route | 42 / 476 | 384 | Settings tabs, including localization, policy, and operations. Deep tabs load independently. |
| `/statements` | Route | 27 / 452 | 457 | Partner selection, period list, paged detail, and link to Ledger. See the empty-state finding. |
| `/team` | Inherited | 22 / 580 | 406 | Users and invitations are paged. Role definitions load as a separate list. |
| `/wallets` | Inherited | 34 / 732 | 432 | Partner directory, negative balances and review queue are separate reads. |

### Partner pages

| Route | Loading boundary | TTFB / LCP (ms) | Initial JS (KiB) | Coverage and performance notes |
| --- | --- | ---: | ---: | --- |
| `/partner` | Route | 43 / 460 | 391 | Company overview, recent work, financial summary and time-slot strip. |
| `/partner/bookings` | Route | 25 / 304 | 524 | Partner-scoped list and summary. New reservations open the catalog flow. |
| `/partner/chat` | Inherited | 39 / 468 | 379 | Partner conversation and bounded older history. Persistent shell provides live updates. |
| `/partner/disputes` | Route | 34 / 768 | 461 | Partner case list, selected detail and uploads. Criteria and retry feedback are important when filtered. |
| `/partner/finance` | Route | 29 / 756 | 474 | Monthly summary and activity, ledger and balance data. See the layout shift and empty-state findings. |
| `/partner/notifications` | Route | 85 / 768 | 383 | Same paged notification component with Partner scope. |
| `/partner/products` | Route | 26 / 168 | 394 | Paged catalog, search and separate preview. The booking dialog is loaded on demand. |
| `/partner/reports` | Route | 32 / 748 | 388 | Company-scoped activity/finance report with date filter and export. |
| `/partner/search` | Route | 39 / 744 | 376 | Company-scoped search with a query prompt, debounced input and paging. |
| `/partner/settings` | Route | 45 / 792 | 469 | Company details, preferences and currency-change requests loaded separately. |
| `/partner/statements` | Route | 26 / 716 | 463 | Company statements and paged line details with a separate finance link. |
| `/partner/team` | Inherited | 35 / 572 | 408 | Company-scoped roles, users and invitations. User pages are bounded. |
| `/partner/wallet` | Inherited | 24 / 640 | 432 | Account shell, configuration, activity and booking summary. Mobile LCP was checked again. |

### Public pages

| Route | Loading boundary | TTFB / LCP (ms) | Initial JS (KiB) | Coverage and performance notes |
| --- | --- | ---: | ---: | --- |
| `/explore` | Route | 36 / 524 | 295 | Server-rendered overview and first catalog page. The harness blocked the external hero video. |
| `/explore/trips` | Route | 42 / 448 | 319 | Public catalog grid with server filters and first-page results. Mobile LCP was checked again. |
| `/explore/trips/[code]` | Route | 31 / 376 | 295 | Single-tour data and related cards. Independent detail loader. |
| `/photo-credits` | Inherited | 26 / 304 | 295 | Lightweight attribution content in the public layout. |
| `/verify/voucher` | Inherited | 31 / 156 | 248 | Verification form and invalid-reference branch. This run did not verify a real voucher token. |

### Authentication and access pages

| Route | Loading boundary | TTFB / LCP (ms) | Initial JS (KiB) | Coverage and performance notes |
| --- | --- | ---: | ---: | --- |
| `/accept-invitation` | Inherited | 35 / 140 | 273 | Invitation-unavailable branch for a missing token. |
| `/access-denied` | Inherited | 43 / 140 | 255 | Access-denial render and return-to-workspace actions. |
| `/account-setup` | Inherited | 36 / 136 | 271 | Temporary-password staff flow, measured with the required staff state. |
| `/complete-profile` | Inherited | 38 / 232 | 284 | Agency profile completion form. Submit feedback is separate from the auth route fallback. |
| `/forgot-password` | Inherited | 28 / 168 | 280 | Redirects to the recovery state on `/login`. |
| `/login` | Inherited | 21 / 156 | 280 | Authentication form and shared auth skeleton. The external hero image was blocked in the lab run. |
| `/register` | Inherited | 27 / 172 | 283 | Partner registration form with shared auth loading state, validation and submit controls. |
| `/reset-password` | Inherited | 35 / 252 | 274 | Reset flow opened without a valid reset token. |
| `/security-setup` | Inherited | 29 / 116 | 446 | Signed-in MFA setup form. Enrollment was outside the performance capture. |
| `/staff-invitation` | Inherited | 23 / 232 | 271 | Missing token intentionally produced a `400` on the invitation lookup. |
| `/two-factor` | Inherited | 34 / 188 | 318 | Challenge UI loaded in preview mode. This was not a live OTP timing run. |

## Throttled mobile results

The sample covers the 26 listed pages. For mobile outliers repeated twice, the median uses all three observations. Any thresholds below are lab triage only.

| Route | Initial LCP (ms) | Median LCP if repeated (ms) | Initial CLS | JS (KiB) | Longest task (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `/` | 1316 | — | 0.000 | 384 | 202 |
| `/partner` | 1452 | — | 0.001 | 391 | 301 |
| `/bookings` | 1780 | — | 0.012 | 518 | 223 |
| `/partner/bookings` | 1804 | — | 0.012 | 524 | 214 |
| `/approvals` | 1544 | — | 0.001 | 458 | 242 |
| `/products` | 1544 | — | 0.000 | 398 | 287 |
| `/products/[productId]` | 6388 | — | 0.000 | 509 | 546 |
| `/partner/products` | 2476 | — | 0.001 | 394 | 231 |
| `/wallets` | 1648 | — | 0.001 | 432 | 224 |
| `/partner/wallet` | 4464 | 4352 | 0.001 | 432 | 377 |
| `/finance` | 1392 | — | 0.040 | 469 | 224 |
| `/partner/finance` | 1580 | 1676 | 0.183 | 474 | 195 |
| `/statements` | 1472 | — | 0.000 | 457 | 234 |
| `/partner/statements` | 1648 | — | 0.001 | 463 | 243 |
| `/disputes` | 4348 | 4464 | 0.122 | 457 | 205 |
| `/partner/disputes` | 1708 | — | 0.001 | 461 | 242 |
| `/team` | 1436 | — | 0.000 | 406 | 201 |
| `/partner/team` | 1384 | — | 0.011 | 408 | 218 |
| `/email-center` | 1892 | 1824 | 0.125 | 386 | 258 |
| `/readiness` | 1796 | 1772 | 0.153 | 381 | 252 |
| `/chat` | 1344 | — | 0.029 | 372 | 250 |
| `/partner/chat` | 1480 | — | 0.030 | 379 | 269 |
| `/explore` | 2112 | — | 0.000 | 288 | 394 |
| `/explore/trips` | 3912 | 3912 | 0.000 | 311 | 277 |
| `/explore/trips/[code]` | 4008 | 4008 | 0.000 | 288 | 270 |
| `/login` | 1392 | — | 0.000 | 280 | 218 |

### Arabic mobile profile

| Route | English HTML (KiB) | Arabic HTML (KiB) | Arabic LCP (ms) | Arabic CLS |
| --- | ---: | ---: | ---: | ---: |
| `/login` | 14 | 113 | 1700 | 0.000 |
| `/bookings` | 22 | 121 | 2080 | 0.012 |
| `/approvals` | 23 | 121 | 1676 | 0.002 |
| `/partner/wallet` | 18 | 117 | 5292 | 0.001 |
| `/partner/products` | 22 | 121 | 2680 | 0.001 |
| `/explore/trips` | 21 | 120 | 4500 | 0.001 |

Mobile LCP stayed slow in the repeated samples for `/partner/wallet` (4.35 s median), `/disputes` (4.46 s median), `/explore/trips` (3.91 s median), `/explore/trips/[code]` (4.01 s median). The initial Partner Finance, Readiness, Email Center and Platform Dispute views had CLS above 0.10. Repeat samples kept CLS above 0.10 for all four. The deep-link tour editor resolved on retest and recorded one mobile LCP of 6.39 s. Its timing includes the editor opening after the alias redirect.

## Slow and unavailable data states

`Slow` delays selected reads by 1.8 s. `503` counts matching failed attempts, so retries and separate requests are included. For example, one page can fire several requests that match the same prefix. `Shimmer` includes inherited route placeholders. `Busy` means a visible `aria-busy` flag was captured. Retry is the recovery control used by the harness, with reload when no matching button was visible during the observation window.

| Route | Slow requests | Highest visible shimmer count | Busy observed | Injected 503 requests | Recovery |
| --- | ---: | ---: | --- | ---: | --- |
| `/` | 1 | 86 | No | 3 | button |
| `/partner` | 1 | 86 | No | 3 | button |
| `/bookings` | 2 | 24 | Yes | 6 | button |
| `/partner/bookings` | 2 | 24 | Yes | 6 | button |
| `/approvals` | 4 | 86 | No | 6 | button |
| `/products` | 1 | 58 | No | 3 | reload |
| `/products/[productId]` | 1 | 86 | No | 2 | reload |
| `/partner/products` | 1 | 86 | Yes | 3 | button |
| `/wallets` | 9 | 86 | No | 23 | button |
| `/partner/wallet` | 6 | 34 | No | 11 | button |
| `/finance` | 8 | 86 | No | 24 | reload |
| `/partner/finance` | 4 | 86 | No | 12 | reload |
| `/statements` | 1 | 60 | No | 3 | button |
| `/partner/statements` | 1 | 48 | No | 3 | button |
| `/disputes` | 2 | 86 | No | 4 | reload |
| `/partner/disputes` | 2 | 86 | No | 4 | reload |
| `/team` | 2 | 86 | Yes | 6 | button |
| `/partner/team` | 2 | 9 | Yes | 6 | button |
| `/chat` | 2 | 86 | No | 6 | reload |
| `/partner/chat` | 5 | 86 | No | 15 | reload |
| `/readiness` | 1 | 86 | Yes | 3 | button |
| `/email-center` | 2 | 86 | No | 6 | reload |
| `/notifications` | 6 | 30 | No | 12 | button |
| `/partner/notifications` | 6 | 30 | No | 12 | button |
| `/reports` | 1 | 19 | No | 3 | button |
| `/partner/reports` | 1 | 86 | No | 3 | button |
| `/audit` | 1 | 25 | No | 3 | button |
| `/partners` | 1 | 0 | No | 3 | button |
| `/partners/[partnerId]` | 1 | 0 | No | 3 | button |
| `/partner-groups` | 1 | 86 | Yes | 3 | button |
| `/booking-tags` | 1 | 0 | No | 3 | reload |
| `/partner/settings` | 1 | 0 | No | 3 | button |
| `/explore` | 1 | 35 | No | 3 | reload |
| `/explore/trips` | 1 | 65 | No | 3 | reload |
| `/explore/trips/[code]` | 3 | 37 | No | 9 | reload |
| `/verify/voucher` | 1 | 35 | No | 3 | reload |
| `/ (shell dependency)` | 3 | 86 | No | — | — |
| `/partner (shell dependency)` | 3 | 86 | No | — | — |

- Reduced motion on `/bookings` sampled the shared placeholder pseudo-element animation as `none`.

- Reduced motion on `/explore/trips` sampled the shared placeholder pseudo-element animation as `none`.

- Reduced motion on `/team` sampled the shared placeholder pseudo-element animation as `none`.

With the session/access endpoints slowed by 1.8 s per matched read, neither workspace showed visible page text in direct-navigation captures through about 2.9 s. The same-shell navigation check below shows that the existing shell can stay visible when the render only waits on the destination data.

### Navigation from an already open workspace

The driver followed real sidebar links with destination reads delayed by 1.8 s. The shared navigation stayed visible in each sampled transition.

| Destination | Delayed reads | Placeholder around 0.6 s | Placeholder around 2.9 s |
| --- | ---: | --- | --- |
| `/bookings` | 2 | Visible | Cleared |
| `/products` | 1 | Visible | Cleared |
| `/wallets` | 7 | Visible | Visible |
| `/partner/statements` | 1 | Visible | Cleared |

### Interaction follow-ups

The interaction probes cover sign-in feedback and selected dialogs on the main workflows. They use synthetic records. A zero match means the dialog was inspected without a delayed request on the selected pattern.

| Route and action | Delayed requests | Observed dialog or outcome |
| --- | ---: | --- |
| `/login` · sign in | 1 | Submit spinner appeared, followed by the workspace loading skeleton. |
| `/bookings` · new reservation | 1 | New Reservation |
| `/bookings` · view booking | 3 | Audit Ready Tour |
| `/partner/products` · view details | 0 | Audit Ready Tour |
| `/partner/wallet` · add funds | 1 | Top up Wallet |
| `/disputes` · new case | 0 | New Dispute Case |
| `/partner/disputes` · new inquiry | 1 | New Inquiry |
| `/team` · add user | 0 | Add staff account |
| `/products` · New Product | 1 | Draft was created and the editor kept the draft open. |
| `/statements` · Prepare Statement | 0 | Generate Monthly Statement |
| `/approvals` · submitted booking detail | 1 | Approval Queue |
| `/settings` · System Health | 4 | System Settings |
| `/search` · Search records | 1 | Search |
| `/partner/search` · Search records | 1 | Search |

The unmatched public URL returned HTTP `404` and rendered the application not-found screen.

### Shell refresh measurement

The driver observed API requests forwarded by the local Next server. It grouped startup, one synthetic focus plus visibility event pair, and the following 47 seconds. Active SSE connections are excluded from the counts.

| Route | Startup | Focus + visibility | 47 s idle | Most frequent idle paths |
| --- | ---: | ---: | ---: | --- |
| `/team` | 25 | 13 | 7 | `/api/platform/chat/presence` ×2, `/api/access-context` ×1, `/api/notifications` ×1, `/api/platform/disputes` ×1 |
| `/partner/team` | 16 | 8 | 5 | `/api/partner/chat/presence` ×2, `/api/access-context` ×1, `/api/notifications` ×1, `/api/partner/disputes` ×1 |

## Suggested fix order

1. Distinguish pending, empty, error, and stale-data states on financial and operational lists. Add local retry and accessible busy announcements where the fault and mobile checks show gaps.
2. Reduce shared-shell fetches, give broad search and Reports their own measured budgets, and remove historical scans from current Readiness views where the rules allow it.
3. Slim the Arabic bootstrap and defer noncritical JavaScript and media. Rerun the same phone profiles and check layout shifts on Finance, Disputes, Readiness, and Email Center.
4. Validate the release image on Linux with the intended proxy, API, worker, PostgreSQL and existing sites. Measure p95 during a realistic mix of searches, bookings, reports, uploads, PDFs, live connections and scheduled jobs. Record peak service memory, CPU throttling, disk headroom and queue age before making a capacity claim.

## Implementation follow-up

- Finance activity, monthly Finance, Statements, Disputes, Chat, Email Center, Booking Tags and Partner Groups now distinguish initial loading, successful empty results and failed reads. Lists that have already loaded can keep results for the same filters during a failed refresh. Retry is available from the affected view. Finance opens Payment Terms without requesting ledger or transfer history.
- The protected Admin and Partner layouts stream an announced placeholder while authentication and access checks run. Chat, Team, Wallet, Readiness and Email Center have page-specific placeholders. Booking manifests and Wallet action forms load when opened. Authentication pages use bundled responsive images.
- The workspace header and both versions of the sidebar share a permission-scoped count request. Notification and Wallet review details are fetched when their controls open. Queries respect tenant, assignment and owner scope.
- Reports aggregate booking states and cancellation evidence in PostgreSQL. Search compares repeated ledger metadata once per matching company, booking or entry type and retains ranking and cursor ordering. Readiness reads the frozen requirements and time zone for the initial scan, then loads the operational detail for candidate bookings. It still checks all eligible records for diagnostics and cursor consistency. Public Catalog uses a smaller card query and reuses prepared facets and pagination data.
- The initial translation payload includes interface text for the current route and preserves dynamically translated names. The browser fetches the full versioned catalog for subsequent navigation and language changes. The same six Arabic routes rendered right-to-left with the same headings as the baseline. Their transferred document sizes went from 113–121 KiB to 58–88 KiB. The sample is the initial HTML transfer. The versioned catalog fetched after hydration is a separate request.

The local browser sweep opened 52 desktop routes and 26 throttled phone routes. Targeted checks included initial failures and retry, slow route and shell responses, reduced motion, modal entry points, and six Arabic routes. A separate Finance check injected failures into the monthly summary on both sides, verified the stale-data message and retry, and observed zero history requests until All Activity opened. The Notifications dropdown made zero feed requests while closed and recovered using its own Retry button after an injected failure in both workspaces. Anonymous and cross-role redirect destinations also passed. The test database was disposable and used synthetic records.

### Local performance comparison

The follow-up sent 864 requests across concurrency levels 1, 10 and 50 using about 1,000 tours, 10,000 bookings and 100,000 ledger entries. The benchmark recorded zero HTTP or transport errors. Each latency is p95 in milliseconds, before → after.

| Concurrency | Reports | Broad Search | Public Catalog | Mixed requests per second |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 322 → 150 | 808 → 483 | 16 → 71 | 10.2 → 11.4 |
| 10 | 905 → 280 | 1,188 → 372 | 182 → 287 | 40.9 → 52.9 |
| 50 | 4,514 → 924 | 1,537 → 670 | 731 → 610 | 43.3 → 70.8 |

The median Public Catalog database-operation count fell from three to two. Its latency result varied by concurrency. At 50 concurrent requests, Reports and broad Search p95 fell by about 80% and 56%, respectively.

| Route | Startup API requests | Focus + visibility | 47 seconds idle |
| --- | ---: | ---: | ---: |
| Admin Team | 25 → 15 | 13 → 4 | 7 → 3 |
| Partner Team | 16 → 15 | 8 → 5 | 5 → 3 |

On the priority phone revisit, initial JavaScript was about 449 KiB on Admin Bookings, 396 KiB on Partner Wallet, 398 KiB on Partner Finance, and 380 KiB on Admin Disputes. Their baseline samples were about 518 KiB, 432 KiB, 474 KiB and 457 KiB, respectively. Admin Disputes still measured about 4.3 seconds LCP and 0.12 CLS in the throttled phone sample.

Production build, lint, TypeScript, Prisma validation, and the localization audit passed. The full API unit run passed 342 tests. The focused integration suites passed 76 tests covering reports, permissions, search, public catalog, localization, Chat, booking financial posting and Readiness. The updated catalog and Search regressions passed their separate reruns.

The shared DigitalOcean host still needs deployment smoke tests and a capacity measurement with the five existing sites present. Production CPU, memory, disk and worker queue headroom are outside the local measurements.

### Booking header, Disputes, and catalog follow-up

- Admin and Partner booking dialogs now preserve the guest phone when the URL-based detail response replaces the row used to open the dialog. A delayed detail response and a direct reload both kept the header WhatsApp link visible in browser checks.
- Disputes starts the first list read on the server through the existing authenticated API. Both workspaces issued one upstream list request and zero duplicate browser list requests when opening a populated page. An anonymous request redirected to login without receiving the case. Partner lookup, case controls, messaging, collection details and receipt previews load when needed.
- Admin Disputes had a **1.36 s median LCP** over three follow-up runs with the prior throttled-phone profile. The previous comparable capture was **4.32 s**. CLS moved from **0.122** to **0.097**, and initial JavaScript fell from about **380 KiB to 358 KiB**. The mobile timing samples used the empty list. The populated list and case navigation were checked separately.
- The API warms the default-language Public Catalog index after startup. Catalog responses report metadata and index timings. A shared database revision makes saved price and visibility updates invalidate cached cards across API processes. The deployment migration adds the three pricing revision triggers. On a browse request begun after a tour became restricted, the tour was immediately excluded. Returning it to public visibility restored the result.
- In a separate endpoint-only comparison with the same 1,000-tour fixture, a cold request moved from **456–466 ms to 386–391 ms**. Warm p95 moved from **8.7 to 7.4 ms** at concurrency 1 and **72.1 to 58.3 ms** at concurrency 10, with 40 timed warm requests per level. These measurements exclude production startup warming and are separate from the earlier mixed workload.
- Clean Chromium reported zero hydration warnings while opening Bookings and Disputes for both workspaces. The reported `bis_skin_checked` attribute was absent from clean-browser checks on `/` and `/login`. Browser-side injection can still be checked using an extension-free developer profile.

The Linux/amd64 release image built successfully. Its API passed readiness on the isolated database, and the first browse request after startup used the warmed index and returned 12 cards from the 1,000-tour fixture. The production build, lint, TypeScript, Prisma and localization checks passed. The full API unit suite passed 342 tests, the focused integration run passed 13, and both maintained booking modal browser tests passed. The local demo database received `20261123150000_public_catalog_revision`. The shared host requires that migration during its release process and a separate capacity check there.
