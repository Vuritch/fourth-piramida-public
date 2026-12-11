# Live updates, performance, concurrency and server recovery audit

Date: 26 October 2026. Finance and payment workflows are excluded.

**Follow-up:** The ten findings and three improvements were implemented and verified in the [fix report](/D:/project/docs/live-updates-scale-concurrency-fixes-2026-10-26.md). The sections below preserve the original pre-fix audit findings and measurements.

**Result: fixes are required before heavier use or deployment across multiple API instances.** Ten findings are recorded below: four high-priority reliability/scaling defects, five medium-priority defects or measured performance issues, and one low-priority error-message issue.

This deliverable records the original audit and reproduction evidence. Current implementation, verification and rollout results are in the linked fix report. Tests used the owned local schema `fp_test_scale_audit_20261026`, separate verification ports, fictional accounts and isolated upload storage.

## Scope and evidence quality

The audit covers:

1. Live booking updates, open detail panels, muted alerts, dirty forms, visibility changes, stream interruption, suspension and tenant/assignment changes.
2. Booking lists, summaries, approval queues, booking search, catalog pagination/lookup, Readiness, unread-message growth, HTTP load and 20 open browser sessions.
3. Competing submissions, last-seat allocation, stale pickup edits, confirmation/rejection/request-changes bursts, rollback and retry.
4. Separate API processes, cross-instance downloads/quotas, process and database-connection interruption, graceful shutdown, push disabling and interrupted uploads.

The host was Windows 11 with an i7-10750H, 12 logical processors and approximately 15.8 GiB RAM. API request pools used the default five connections per process. Browser measurements used Chromium and a production Next.js build. Separate API processes shared the isolated PostgreSQL schema. Background application jobs were disabled during load measurements.

Source commit `312c61a71535ea73778a16f01d074bf3566e1ec5` had substantial uncommitted work before the audit. Four captured source-file hashes changed during execution: booking lifecycle, booking notifications, booking table and booking manifest. Their final contents were preserved separately. Benchmark numbers describe the measured build and datasets; they are not certification of all later working-tree edits. Reported fault paths were checked against current source. Recheck a frozen final build after remediation.

Evidence directory: [live-scale-audit-2026-10-26](/D:/project/artifacts/live-scale-audit-2026-10-26).

## Findings requiring fixes

### A01 — Booking writes can exhaust the connection pool when email preparation is enabled — P1

**Affected:** Admin pickup edits and booking decisions, Partner submission, and other operations using the shared booking-notification path.

**Reproduction:** With SMTP configured, a five-request pickup-edit burst against one booking returned five HTTP 500 responses. Eight concurrent edits also all returned 500. The same tests with email preparation disabled returned one success and the remaining clear conflicts, within roughly 41–87 ms. With email preparation enabled the failing bursts took approximately five seconds.

Additional tests reproduced the issue across separate API processes. Twelve competing submissions committed one submission and one capacity hold, while eleven requests returned generic 500 errors. Twelve clients competing for one seat retained exactly one seat, but the losing requests received server errors. Five distinct Admin requests with email preparation enabled also failed: four of five confirmations, all five rejections and all five request-changes attempts returned 500 in the observed burst.

**Cause:** The booking operation holds an interactive transaction while preparing notification email metadata. The call to `prepareLocalizedTransactionalEmail` does not supply its transaction reader, so it performs additional reads through the global database client. Transactions and contenders can occupy the request pool while the winning transaction waits for another connection. The pool diagnostic reproduced five occupied connections and transaction/lock waiting; logs include Prisma `P2028` failures.

**Impact:** A small group of simultaneous users can prevent valid operational work. Errors say “An unexpected error occurred,” leaving users unsure whether an action succeeded. Tested version, transaction and capacity protections prevented duplicate commitment and overbooking; the error and availability behavior is still defective.

**Fix direction:** Keep metadata reads on the current transaction reader or prepare immutable metadata outside the locked transaction with appropriate revalidation. Review other global-client calls inside booking transactions. Classify genuine retryable contention separately from stale versions, and retain idempotency/version guarantees. Increasing the pool alone does not remove this failure pattern.

**Closure tests:** SMTP configured; pool size five; bursts against both the same booking and different bookings; one and multiple API instances; successful commits and rejected contenders must have clear, correct outcomes without generic 500 errors.

Evidence: `contention-control.json`, `pool-proof.json`, `decision-bursts.json`, `submit-control.json`, `multiprocess-results.json`. Source: [notification preparation](/D:/project/apps/api/src/modules/bookings/booking-notifications.ts:141), [default reader](/D:/project/apps/api/src/modules/localization/localized-email.ts:45).

### A02 — Unread-message growth can break booking lists and slow other companies — P1

**Affected:** Booking lists whose unread-message calculation includes a company with a large unread backlog.

**Reproduction:** Twenty thousand distinct unread messages produced 100,000 unread notification references across the fixture company's recipients. Every tested Partner booking-list request then returned HTTP 500: 15 sequential requests and 40 requests at parallelism 20. The messages belonged to a booking outside the visible 25-row page.

The direct service reproduction identified `database.businessMessage.findMany()` and Prisma `P2029`: “The query parameter limit supported by your database is exceeded.”

| Unread messages | Sequential list p95 | Parallel list p95 | Observed result |
| --- | ---: | ---: | --- |
| 500 | 51 ms | 460 ms | All measured requests returned 200 |
| 5,000 | 229 ms | 2,431 ms | All measured requests returned 200 |
| 20,000 | 478 ms | 7,198 ms | All measured requests returned 500 |

**Cause:** Each page loads unread message notifications beyond its visible booking IDs, constructs an undeduplicated message-ID list, and sends it to another query. Work and parameter count grow with the backlog rather than the page size.

**Impact:** Ordinary booking browsing can become unavailable as history accumulates. The failed parallel profile pushed one API process to roughly 1.19 GB RSS. In a separate noisy-neighbor test, another company's otherwise successful list request took 7,413 ms while 20 failing requests ran. That mixed test had only two healthy-company observations; it demonstrates interference rather than establishing a general tail-latency statistic.

**Fix direction:** Calculate unread counts in the database for the visible booking IDs and authorized recipients. Deduplicate message identity where company-level counts are intended. Keep query parameters and memory bounded independently of inbox size.

**Closure tests:** Large backlogs belonging to both visible and off-page bookings; multiple recipients per message; read/archive changes; assigned staff and company separation; simultaneous healthy and heavily loaded companies; bounded memory and parameter counts.

Evidence: `unread-and-pages.json`, `unread-error-proof.json`, `noisy-neighbor.json`. Source: [unread lookup](/D:/project/apps/api/src/modules/bookings/booking-lifecycle.service.ts:145).

### A03 — Readiness can refuse small period-filtered views after overall confirmed volume exceeds 20,000 — P1

**Affected:** Admin Readiness across a large booking population.

**Reproduction:** The large fixture contained 100,196 bookings and 20,062 eligible confirmed bookings. “Today,” “Next 7 days” and “Diagnostics” each returned `503 READINESS_POPULATION_LIMIT` in all five requests per route. A Partner-filtered Today view returned zero rows successfully, but took up to 2,754 ms.

**Cause:** The population guard and scan start from confirmed bookings before applying the period classification. A small current-period result does not prevent unrelated historical/future confirmed records from exhausting the population budget.

**Impact:** The unfiltered operational dashboard stops working as total booking history grows. Even a filtered empty period can require a large scan. The response is explicit and avoids silently incomplete counts, which is good, but it imposes a scaling boundary on a routine operational view.

**Fix direction:** Reduce the candidate population using the requested period and applicable completion/service-time boundaries before enforcing limits. Consider querying the maintained readiness projection and paginating in the database. Preserve timezone correctness and explicit freshness/error states.

**Closure tests:** More than 20,000 confirmed records with only a small current-period population; old completed records; mixed timezones; Partner/Product filters; complete counts and bounded query cost.

Evidence: `large-edges.json`. Source: [population guard](/D:/project/apps/api/src/modules/bookings/booking-readiness-dashboard.service.ts:89).

### A04 — Prepared voucher downloads are tied to one process and disappear on restart — P1 for multi-instance deployment

**Affected:** Admin and Partner voucher downloads through multiple API instances or during a restart.

**Reproduction:** Preparing a Partner voucher on server A returned 201. Downloading with the same authorized session returned 200 on A and 404 on B immediately, while the published ticket expiry was still in the future. A restart of A also invalidated the ticket before expiry. The message claimed the download had expired.

**Cause:** Prepared PDF bytes and tickets are stored in an in-memory `Map` belonging to one process.

**Impact:** A load balancer can send a valid download to a server that cannot find it. Rolling restarts interrupt downloads within their advertised validity period.

**Fix direction:** Use shared short-lived storage/ticket state, or a secure stateless preparation/download design with authoritative access checks. Keep actor, company, document and expiry binding. Affinity alone does not address restart loss.

**Closure tests:** Prepare on A/download on B; both roles; expired and revoked access; replay policy; restart and rolling replacement; memory/storage limits and cleanup.

Evidence: MP06 and MP11 in `multiprocess-results.json`. Source: [ticket store](/D:/project/apps/api/src/modules/documents/document-download-store.ts:8), [download lookup](/D:/project/apps/api/src/modules/documents/document-pdf.service.ts:234).

### A05 — User/API safety limits are enforced separately by each process — P2

**Reproduction:** A configured two-request quota allowed four immediate requests when alternating between two processes. Only the fifth and sixth requests were limited. Six live streams on A caused a seventh stream on A to receive 429, while the same user's additional stream on B received 200.

**Impact:** Aggregate quotas increase with replica count and reset with process state. Per-process protection still exists, but it does not provide a shared user/abuse budget.

**Fix direction:** Distinguish local resource-concurrency limits from quotas that must apply across the service. Enforce shared quotas at an appropriate common gateway/store, retain bounded local protection, and define failure behavior when shared enforcement is unavailable.

**Closure tests:** Multiple processes, restart, expiry windows, authenticated users behind one IP, anonymous traffic, costly endpoints, shared-enforcement failure and correct retry hints.

Evidence: XR01/XR02 in `additional-replicas.json`. Source: [API limiter](/D:/project/apps/api/src/request-rate-limit.ts:23), [stream limit](/D:/project/apps/api/src/modules/notifications/notification-stream.ts:293).

### A06 — The booking-push disable switch does not disable booking push — P2

**Reproduction:** An API process started with `BOOKING_PUSH_ENABLED=false` still emitted booking-change events. Its test stream recorded seven events.

**Cause:** Environment parsing preserves the literal string `"false"`, while notification-stream code checks it as a boolean. Both `"true"` and `"false"` are truthy strings.

**Impact:** Operators cannot rely on the documented switch to disable booking push during an incident or deployment recovery.

**Fix direction:** Use an explicit boolean comparison consistently or expose a correctly typed boolean setting. Add a disabled-mode integration test with actual processes and browser fallback coverage.

Evidence: XR03 in `additional-replicas.json`. Source: [environment parser](/D:/project/apps/api/src/environment-config.ts:10), [push checks](/D:/project/apps/api/src/modules/notifications/notification-stream.ts:58).

### A07 — Exact-reference booking search still scans the booking population — P2 performance issue

**Reproduction:** At approximately 100,000 bookings, a global booking search for one exact reference had p95 2,414 ms across five sequential requests. The booking-list search had p95 1,155 ms and returned one result. Captured query plans evaluated the full booking population: global search took about 2,939 ms; the list-ranking query scanned and rejected 100,195 rows to return one.

**Impact:** A common precise lookup gets slower with history size, even without a large user burst. General search and details also developed long tails under the 100-client profile below.

**Fix direction:** Add index-friendly exact-reference lookup before broad ranking, then review joined text predicates, ranking and count plans. Keep authorization inside the candidate query and preserve cursor ordering.

**Closure tests:** Exact, partial, broad and no-match searches; every supported search field; all roles/scopes; large histories; stable pagination and plans under realistic concurrency.

Evidence: `large-edges.json`, `search-query-plans.json`, `summary.json`.

### A08 — Suspension is explained as session expiry — P3 UX/error-message issue

**Reproduction:** Suspending the assigned staff account correctly caused `403 ACCOUNT_SUSPENDED`, closed its stream and displayed a protective screen. That screen said “Session Expired” and offered refresh/sign-in, rather than explaining suspension and directing the user to the workspace owner.

**Impact:** Protection works, but the recovery instructions describe a different problem. A user may repeatedly sign in without being able to regain access.

**Fix direction:** Distinguish expired authentication, suspension, access expiry and removed permissions in the client event/recovery state. Preserve unsaved work behind the protective screen when appropriate.

Evidence: suspension cases and `revoked-ui` attachments in `browser-final-report.json`. The initial assumption that the old detail DOM must disappear was rejected after visual inspection: the protective screen intentionally blocks interaction while preserving entered data.

### A09 — Delayed pickup autofocus can overwrite the wrong field — P2

**Reproduction:** In the mobile browser run, the test entered a hotel name and then room `202`. The saved notification recorded `Hotel: Original Hotel → 202`; room remained `101`. A focused check opened quick pickup editing, chose Room and waited for the delayed callback. Focus ended on Hotel, and the room-focus assertion failed. The same mobile journey passed on rerun, showing the timing dependence.

**Cause:** `beginPickupEdit` schedules an unconditional focus/select operation after 120 ms. It can override a field the user has already selected.

**Impact:** Fast keyboard, paste or automated interactions can put room text into Hotel. Users can save a syntactically valid but incorrect pickup location.

**Fix direction:** Apply autofocus only while the initial focus request is still valid. Respect subsequent user focus/pointer changes and cancel pending focus on close or record change. Prefer lifecycle-bound focus management over a global delayed ID lookup.

**Closure tests:** Immediate room selection; rapid hotel/room input; keyboard/paste/autofill; both viewport sizes; record switching and closing before the callback; verify submitted field values as well as notifications.

Evidence: mobile failure in `browser-final-report.json`; focused regression in `browser-focus-report.json`; current production-build reproduction in `browser-current-focus-report.json`. The last check controlled browser time and verified focus moved from `pickup-room-input` to `pickup-hotel-input` after the user selected Room. An uncontrolled current-build rerun passed, consistent with the timing dependence. Source: [delayed focus](/D:/project/apps/web/components/booking-manifest-panel.tsx:444).

### A10 — A process crash can leave an unregistered uploaded file — P2 storage/recovery issue

**Reproduction:** With controlled local storage, an upload wrote its blob and then waited for the locked booking row. Killing the API at that point left one stored file and zero document metadata rows. Retrying through the other API succeeded with 201, leaving two stored files but only one registered document. One file was therefore untracked.

**Cause:** Storage is written before the metadata transaction. Normal exception cleanup removes the object, but a killed process cannot execute that cleanup. Ordinary booking-document retention selects registered document rows.

**Impact:** Unregistered files can accumulate and fall outside normal booking-linked retention. The local failure was reproduced; production S3/scanner behavior and bucket lifecycle configuration require their own deployment check.

**Fix direction:** Introduce durable upload intent/staging and recovery, or a safe age-based reconciliation process for unreferenced objects. Protect active uploads and replacement history. Verify private/versioned object storage cleanup separately.

**Closure tests:** Kill before/after storage write and metadata commit; retry without duplicate active documents; orphan reconciliation; versioned storage; remove/restore/retention interactions. The audit removed both of its isolated test files afterward.

Evidence: `upload-crash.json`. Source: [storage write before transaction](/D:/project/apps/api/src/modules/bookings/booking-document.service.ts:203), [registered-document cleanup](/D:/project/apps/api/src/modules/bookings/booking-document-cleanup.service.ts:10).

## Measured performance

These are local measurements, not supported-production-capacity claims. Values are p95 response time. The 100-client runs were short bursts, not 100 simultaneous browser tabs.

| Synthetic booking volume | Active HTTP clients | List | Summary | Booking search | Detail | Approval queue | HTTP errors in measured phase |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10,000 | 20, with 20 streams | 106 ms | 78 ms | 157 ms | 185 ms | 118 ms | 0 |
| 10,000 | 100 burst | 962 ms | 716 ms | 823 ms | 845 ms | 762 ms | 0 |
| 50,000 | 20, with 20 streams | 182 ms | 136 ms | 605 ms | 353 ms | 338 ms | 0 |
| 50,000 | 50, with 20 streams | 578 ms | 396 ms | 1,128 ms | 594 ms | 638 ms | 0 |
| 50,000 | 100 burst | 1,731 ms | 1,477 ms | 2,698 ms | 3,029 ms | 2,129 ms | 0 |

The ordinary profiles made **9,233 measured HTTP requests**, with zero HTTP failures and zero detected Partner-company mismatches. Their peak sampled RSS for one API process was approximately 557 MiB at the 10,000 profile and 688 MiB at the 50,000 profile. These snapshots do not establish a long-duration leak-free result.

A separate 20-page Chromium exercise confirmed all 20 pages were visible, measured 346 API responses with no errors, and had p95 1,079 ms from navigation until the first booking row was visible. Ten live-update waves were applied during observation. This is not an INP or physical-device certification.

At roughly 100,000 bookings and 1,000 tours, catalog pagination and paged lookup remained responsive: p95 73 ms and 25 ms respectively. Search and Readiness limits are described in A03/A07. Fixture messages were marked read before the ordinary larger-booking-volume profiles so the known unread failure did not contaminate that comparison; the larger dataset still retained the additional message/history rows.

## What worked in the exercised cases

- **Live authorization and delivery:** Separate processes delivered committed updates to the correct company and assigned viewers. Rollbacks did not publish booking changes. Removing an assignment stopped later access/hints. Ownership transfer invalidated old and new company views; the former company lost API access and the new one gained it.
- **All four roles:** Admin, authorized Admin staff, Partner Admin and assigned Partner staff could read permitted bookings. Foreign-company and unassigned staff reads were denied. Authorized Admin staff could confirm; Partner users could not call the platform confirmation action.
- **Muted alerts:** Booking updates reached open authorized views without relying on personal BOOKING alerts. Tests retained current required hotel data.
- **Detail/editor consistency:** Deep-linked Admin and Partner headers outside the current page updated after remote confirmation. Shared pickup instructions updated while a Partner hotel draft retained its typed value. Private operations notes remained hidden from Partner details.
- **Session protection:** Suspension and expired access blocked new API reads/downloads. Both starting and established stream cases reached the protective screen. The wording issue remains A08.
- **Capacity and atomicity:** Competing last-seat requests retained one seat; duplicate submissions retained one lifecycle submission and one hold. Killing an API during a blocked mutation left the prior version/fields intact, and another API could retry successfully. Availability/error handling defects remain A01.
- **Recovery:** The registered API shutdown handler drained its open streams and exited cleanly in the controlled test; the peer stayed available. Terminating an owned PostgreSQL listener recovered in approximately 3.2 seconds. Terminating five owned request-pool connections recovered in approximately 519 ms while the peer remained available.
- **PDF overload:** Eighteen concurrent render requests produced 14 successful responses and four explicit retryable `503 PDF_UNAVAILABLE` responses with retry hints. The rendering concurrency/queue remained bounded. Shared ticket availability remains A04.
- **Pagination completeness:** A static full walk returned 10,196 unique global booking IDs across 102 pages and 5,103 company booking IDs across 52 pages, without duplicates or missing rows in those walks.

## Enhancements and test-maintenance work

1. **Faster degraded-mode refresh:** When streaming was deliberately unavailable, the open Partner row caught up after approximately 60,264 ms. This matches the current one-minute fallback. Consider a shorter bounded interval while disconnected, with backoff and foreground-only polling. Preserve coalescing and the one-request-cycle limit.
2. **Define load budgets:** Decide acceptable p95/p99 list, search, detail and approval times for the expected deployment. The 50,000-booking/100-client tails show where optimization and capacity testing should concentrate. Avoid treating a short error-free run as a production sizing guarantee.
3. **Repair obsolete browser cases:** The initial wider browser run contained four stale cases: two depended on the removed pickup-desk UI, one cleared a now-required hotel and expected confirmation, and one expected retired pickup badge wording. These were separated from product defects. Maintain current non-financial browser contracts and make unexpected failures blocking.
4. **Use frozen-source evidence:** Retain source/build hashes, commands, schema/volume metadata and traces together. Re-run targeted checks after the actual fixes, then the maintained non-financial suite on one agreed final source snapshot.

## Verification record and limits

- Seven refresh-coordinator unit records passed.
- Sixty-seven selected live-stream, booking-capacity, amendment/Partner-editing and pickup-notification integration records passed. Counts include nested test records and are not unique business-scenario counts.
- Fourteen separate-process diagnostics, five additional replica/feature-switch cases, controlled SMTP on/off bursts, four role/recovery probes, unread-growth/noisy-neighbor tests, static pagination walks, query plans, 10k/50k load profiles, 100k/1k-tour edge profiles and an upload-crash reproduction were executed.
- The final current-flow browser set passed eight of nine cases. Its mobile pickup failure led to A09. The mobile rerun passed; a focused autofocus regression failed and reproduced the cause. Stream fallback and suspension assumptions in the initial audit harness were corrected after inspection, without changing production behavior.
- Initial and final production API/web builds passed. All 12 captured critical source files still matched the final-build snapshot at the last comparison. This does not replace the earlier benchmark-snapshot qualification.
- The final API build again returned five HTTP 500 responses in the five-edit email-preparation probe. The current-source unread reproduction again returned Prisma `P2029` with 100,000 unread references for 20,000 distinct messages. The final web build reproduced A09 with controlled browser time. These targeted rechecks do not imply all earlier scenarios were repeated against the final build.

Production hosting, a real load balancer/proxy/TLS chain, Linux/container signal behavior, production S3 and scanner connections, real email delivery, multi-hour memory/traffic soaks and other browser engines were not certified by this local audit. The Windows graceful-shutdown probe invoked the registered SIGTERM handler over audit IPC; hard process termination and PostgreSQL connection loss were tested separately. Background-job throughput belongs to the later worker/deadline audit. Finance/payment correctness and financial throughput remain excluded.

The [evidence index](/D:/project/artifacts/live-scale-audit-2026-10-26/README.md) identifies authoritative results, scripts, traces and intermediate harness failures. The owned test schema was dropped successfully after verification: 100,315 synthetic bookings were removed with the schema, no audit schema remained, and ports 3007/4007–4010 had no test listeners. The upload-crash test removed its two isolated files separately. See [cleanup record](/D:/project/artifacts/live-scale-audit-2026-10-26/cleanup.json). Application business logic was not changed as part of this audit; the added audit browser cases are guarded to the exact synthetic schema.

Remediation should start with A01–A04, then A05–A07 and A09/A10, followed by A08 and the test-maintenance/degraded-refresh enhancements.
