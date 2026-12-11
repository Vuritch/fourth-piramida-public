# Live updates, scale, concurrency and recovery fixes

Date: 26 October 2026. Finance and payment workflows are excluded.

The ten reported defects and three requested improvements have been implemented. This report explains their before/after behavior, examples, verification and deployment limits. The [original audit](/D:/project/docs/live-updates-scale-concurrency-audit-2026-10-26.md) preserves the pre-fix evidence.

## Fixes and examples

### 1. Booking actions with email preparation — A01

**Before:** A transaction held a database connection while email metadata used the global client to request another connection. A small simultaneous burst could occupy the pool and return generic HTTP 500 errors.

**Change:** Notification preparation uses the current transaction reader, including language and translation reads. Reads sharing that transaction connection run sequentially. Genuine transaction-start/expiry contention has clear `BOOKING_BUSY` refresh/check/retry guidance and does not automatically replay an action.

**After/example:** Five people editing one booking produce one saved update and clear conflicts for the other versions. Five unrelated rejections and five unrelated requests for changes succeeded with email preparation enabled. Capacity/version checks remain authoritative: losing last-seat requests cannot take a second seat.

Evidence: `pool-proof.json`, `contention-control.json`, `decision-bursts.json`, `submit-control.json`, `multiprocess-results.json`.

### 2. Booking lists with large unread backlogs — A02

**Before:** Loading one page collected a company's entire unread-message notification population and expanded it into a second query. Twenty thousand messages produced 100,000 references and exceeded the database query-parameter limit.

**Change:** The database counts messages for the authorized visible booking IDs, uses an existence check for unread notifications, and returns one count per booking. A partial index supports unread-message lookup. Counts deduplicate recipients, respect staff notification permissions and assignment scope, and exclude internal messages from Partner results.

**After/example:** A company can retain 20,000 unread messages without breaking its 25-row booking page. If all 20,000 belong to the displayed booking, its count remains 20,000. Multiple company recipients do not multiply that count; staff see their own permitted unread messages.

Evidence: all 55 measured requests at the 20,000-message stage returned 200; 20-client p95 was 561 ms. Ten additional concurrent requests for the booking carrying the full backlog returned accurate counts, with p95 571 ms. See `unread-and-pages.json`, `visible-unread.json`, `noisy-neighbor.json`, and the permanent assigned-staff/privacy regression.

### 3. Readiness and accumulated booking history — A03

**Before:** More than 20,000 eligible confirmed records disabled the dashboard before the selected period was considered, even when Today had no matching tours.

**Change:** The arbitrary overall-population refusal is removed. The service scans lightweight evidence in bounded batches and loads document/waiver/operational relations only for potentially relevant records. It retains timezone-aware classification, evidence diagnostics, snapshot consistency, totals and changed-page protection. Verified completed-ready records avoid unnecessary hydration.

**After/example:** A business with a large future booking population can open Today and Next 7 Days. Unrelated future records do not force every document relation to be loaded or trigger the former 20,000-record error. Invalid evidence continues to appear as a diagnostic rather than a fabricated missing-document result.

Evidence: all measured Today/Next 7 Days/Diagnostics requests succeeded above 20,000 confirmed records. A second large-history check passed all six periods with actual matching Today, Tomorrow, overdue, completed-missing and invalid-policy fixtures. Today returned two expected rows and Next 7 Days returned three. See `large-edges.json`, `readiness-large-positive.json` and the readiness integration suite.

### 4. Voucher downloads across servers and restarts — A04

**Before:** Prepared PDF tickets and bytes existed only in one process's memory. A second server or a restarted first server reported a fresh ticket as expired.

**Change:** Private short-lived prepared PDFs use shared database storage. Tickets are stored as hashes and bound to actor, workspace, document and kind. Authenticated access checks remain required. Expiry is enforced without deleting valid tickets on API shutdown. Shared storage is bounded to 64 MiB of content, 1,024 outstanding tickets and 32 MiB per PDF.

**After/example:** A Partner prepares a voucher through server A, downloads it through B, and can retry within its published three-minute validity period after A restarts.

Evidence: cross-server and restart checks MP06/MP11 passed; binding, expiry and shared byte-budget regressions passed.

### 5. Shared request and live-connection limits — A05

**Before:** Each server had its own user request and stream counters, so adding replicas multiplied the aggregate allowance.

**Change:** General request quotas use atomic shared counters. Live streams acquire renewable, shared user leases; closing a stream releases its slot. Crashed-process slots expire after 45 seconds. Shared-enforcement unavailability returns a clear retryable response. Local resource protection remains bounded.

**After/example:** A two-request quota permits two requests total across A and B, then returns 429 with retry guidance. Six open streams consume the user's service-wide allowance; another server cannot grant a seventh. A closed tab releases its slot, and a killed server cannot reserve slots permanently.

Evidence: MP08, `additional-replicas.json`, `global-rate-limit.integration.test.ts`, `runtime-lease.integration.test.ts`.

### 6. Disabling booking push — A06

**Before:** The string `"false"` was evaluated as truthy, so the disable switch still sent booking-change events.

**Change:** Every push check explicitly compares the configured string to `"true"`.

**After/example:** Setting `BOOKING_PUSH_ENABLED=false` stops booking-change push. Protected API reads and refresh fallback remain available.

Evidence: disabled/enabled separate-process controls in `additional-replicas.json`.

### 7. Precise booking-reference lookup — A07

**Before:** Looking up one complete reference still used broad population scanning/ranking.

**Change:** Index-backed lookup resolves complete standard references and UUIDs before broad ranking, then applies tenant/assignment authorization before returning results or counting the page. General name/word searches keep broad matching; an arbitrary matching Partner reference cannot silently hide other matching guest names. Cursor and count behavior remain scoped.

**After/example:** Searching a complete `FP-…` reference retrieves the permitted booking directly. Searching “Alex” still finds both matching guests even when one agency happens to use “Alex” as its Partner reference.

Evidence: at roughly 100,000 bookings, global precise-reference search p95 was 37 ms and the list lookup p95 was 70 ms, down from 2,414 ms and 1,155 ms in the audit. Query plans captured real read execution through the exact path. See `large-edges.json`, `search-query-plans.json`, and the permanent general-versus-precise search regression.

### 8. Suspension and expired staff access — A08

**Before:** Correctly blocked accounts were told their session had expired and advised to sign in again.

**Change:** API and stream revocation distinguish suspended accounts, expired staff access, changed access and actual session expiry. The protective overlay preserves entered details and gives the appropriate next step. New guidance has Arabic, Polish and German defaults alongside English.

**After/example:** An assigned Partner staff member whose access expires sees “Staff access expired” and guidance to contact the workspace owner. A suspended account sees “Account suspended.” Signing in again is offered for actual session expiry.

Evidence: starting/established stream cases for both suspension and expiry passed; auth-recovery checks passed.

### 9. Hotel/room focus — A09

**Before:** A delayed callback moved focus to Hotel after the user had selected Room. A reproduced interaction saved `202` as the hotel while leaving the room unchanged.

**Change:** Initial focus is managed after rendering and respects an already-selected field. Delayed focus and decorative callbacks are removed. Explicit hotel/room edit actions retain their requested focus.

**After/example:** Open quick editing, immediately select Room, and enter `202`: Room stays selected. Desktop and mobile tests verify that the correct hotel/room values are saved and reach the Partner notification/detail view.

Evidence: controlled-time focus regression and 1440/390 px pickup cases passed. An additional self-contained regression in the regular pickup browser suite also passed against a fresh isolated schema; it checks focus and field values without relying on dated audit fixtures.

### 10. Uploads interrupted by a server crash — A10

**Before:** A stored file could survive a crash without any database record identifying it. Retrying created a second file while the first remained untracked.

**Change:** A durable upload intent is saved before writing storage. Successful document registration removes that intent atomically. The cleanup worker claims expired intents, protects registered files, purges abandoned objects and retries failures. S3 writes have a one-minute request timeout. Normal failure cleanup preserves the original user-facing error.

**After/example:** Kill the API after a file is stored but before metadata commits. The file remains tracked by its recovery intent. Retrying succeeds; after the abandoned intent expires, recovery removes the old file and preserves the successful document. Default recovery eligibility is one hour, followed by the minute-based worker/retry schedule.

Evidence: the real-process hard-kill test retained one durable intent, retried successfully, recovered one abandoned file, and left zero unregistered files after recovery. Production S3/scanner integration remains a deployment check.

## Improvements

- **Disconnected refresh:** Visible booking lists use a ten-second fallback while streaming is unavailable, retaining the existing request coalescing and hidden-tab behavior. The browser outage scenario caught up in 9,430 ms, compared with approximately 60,264 ms in the audit.
- **Maintained tests:** Retired pickup-desk selectors were replaced with the current booking pickup dialog. Tests retain the required hotel during confirmation and check the current booking pickup action. Document-lock assertions use Tour Time Slot wording. The audit-only browser cases remain guarded to their exact synthetic schema.
- **Repeatable sustained testing:** `soak.mjs` accepts duration and client count, exercises all four roles, checks company and assignment separation, samples memory and event-loop behavior, and enforces recorded HTTP/p95/RSS budgets. The operations runbook documents replay and deployment requirements.

## Rollout and verification

Migration `20261026160000_live_scale_reliability` was applied to the local demo schema. Before/after counts stayed at 63 bookings, 68 tours, 17 companies and 29 users. Existing migration records were preserved. No production deployment was performed.

The verification fixtures use a separate owned local schema, fictional accounts, fake SMTP settings and isolated upload storage. Real email delivery and finance/payment workflows are excluded. The evidence directory is [live-scale-fixes-2026-10-26](/D:/project/artifacts/live-scale-fixes-2026-10-26).

The final broader API integration run passed **65 test records**. Six focused core regression records also passed. Nine selected API unit records and 33 frontend/auth-recovery/refresh records passed. Counts include nested and overlapping checks and are not counts of unique business scenarios.

Browser verification covered the 17-case current-flow set: 15 passed in its first run, and the two migrated pickup cases passed after correcting a label selector. The additional permanent Room-focus regression passed on a fresh schema. There were **18 successful browser check executions covering those final cases**, including overlapping focus coverage. Initial fixture/selector/wording failures remain in intermediate logs and were corrected without weakening application validation.

All 14 separate-process cases, five additional replica/switch cases, four role/recovery probes, and six positive large-history Readiness period cases passed. Final API/web production builds, API type checking, lint and localization checks passed.

### Sustained run

The run lasted **902.051 seconds**, with 50 HTTP clients using 50 accounts across all four roles, 20 live streams, two API processes, default five-connection request pools, **100,158 bookings**, **1,008 tours**, **20,000 messages** and **100,000 unread message-notification references**. Background jobs were disabled and SMTP used isolated test settings.

**53,165 measured requests completed with zero HTTP failures and zero detected company/assignment access violations.** All predeclared response-time and RSS budgets passed. Peak sampled RSS for one API process was **689 MiB**, below the 1,024 MiB test budget.

| Route group | Requests | p95 | p99 | p95 budget |
| --- | ---: | ---: | ---: | ---: |
| Booking list | 21,441 | 131 ms | 281 ms | 1,500 ms |
| Booking summary | 21,441 | 119 ms | 241 ms | 1,500 ms |
| Exact-reference search | 4,139 | 87 ms | 212 ms | 750 ms |
| Booking detail | 5,373 | 123 ms | 374 ms | 2,000 ms |
| Approval queue | 771 | 590 ms | 751 ms | 2,500 ms |

Separate ordinary 10k/50k profiles completed 6,672 measured HTTP requests without errors or detected scope faults. The 20-browser exercise observed 351 API responses without errors and first-row-visible p95 of 1,658 ms. Those browser pages are separate from the 50-client HTTP soak.

The short 100-client stress burst at 50k bookings had longer tails: broad search p95 5.4 seconds and detail p95 6.54 seconds. This heavier broad-search workload remains a deployment capacity/query-tuning consideration. The sustained targets above describe the measured paced operational workload. A fifteen-minute run cannot establish multi-hour leak-free behavior or unlimited production capacity.

### Source, cleanup and deployment limits

All **1,224 captured application source/migration files** matched the verification snapshot after the sustained run. The final permanent browser regression changes test coverage only. Source hashes, logs, query plans, traces and the [evidence index](/D:/project/artifacts/live-scale-fixes-2026-10-26/README.md) are retained together.

The owned large fixture schema was dropped after verification, removing its 100,158 synthetic bookings. The fresh schema used for the permanent focus check was dropped separately. Test ports 3007 and 4007–4010 had no remaining listeners at teardown. The upload-crash test removed its isolated stored files. See `cleanup.json` and `focus-fixture-cleanup.json`.

Production load balancer/proxy/TLS behavior, production S3/scanner connections, real email delivery, other browser engines, physical-device performance and multi-hour traffic/memory tests require deployment-specific verification. The Windows graceful-shutdown probe invokes the registered SIGTERM handler through audit IPC; hard process termination and database-connection loss were tested separately. Historical untracked storage objects predating the new upload-intent ledger require inventory review. Existing local migration history was preserved.
