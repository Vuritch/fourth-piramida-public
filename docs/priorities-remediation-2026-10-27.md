# Remediation of the 21 priority audit findings

This follows [the final audit](all-priorities-final-audit-2026-10-27.md). Changes were implemented in the existing Admin and Partner workflows. Finance and payment calculations were excluded. Shared binary-file routes received transport protection; this does not change their financial rules. Existing uncommitted work was preserved against a separate 1,448-file baseline.

## Fixes, resulting behavior, and examples

### F01 — A damaged booking stopped unrelated completions

**Problem:** Reading malformed frozen requirements could throw outside the completion service's recovery block. One booking then stopped the rest of the completion batch.

**Change:** Completion failures are isolated per booking. The damaged record receives durable recovery/attention state and a structured diagnostic, while the batch continues. Successful completion and its audit/notification behavior retain their existing transaction guards.

**Example:** Booking A has damaged frozen requirements and Booking B has finished normally. B completes; A stays available for Admin investigation instead of blocking B. A database regression reproduced both outcomes in the same batch.

### F02 — A worker could continue after losing its job lock

**Problem:** The connection holding the advisory lock could die while the callback used different live database connections. Another worker could acquire the lock while the stale callback continued writing.

**Change:** Each exclusive job pins its advisory lock and database work to the same physical connection. Connection loss aborts the job context, rejects replacement connections, rolls back that connection's transaction, and prevents subsequent stale database operations. Storage operations receive the cancellation signal; SMTP has an ownership check before sending.

**Example:** Worker A loses its connection during a transaction. Its unfinished write rolls back, a later write from A is refused, and Worker B can acquire ownership and retry. The regression killed only the owned job's known PostgreSQL process and verified those outcomes. This does not promise exactly-once delivery for an SMTP request already accepted by an external mail server.

### F03 — Urgent warnings and cancellations waited behind recovery work

**Problem:** An oldest-first readiness queue allowed a large historical backlog to delay a newly due warning or document cancellation.

**Change:** Readiness work now records an indexed deadline derived from the booking's frozen start. A separate bounded job runs every 15 seconds for due boundaries while the ordinary recovery lane continues. Mandatory operational warning emails have higher priority than ordinary booking notices. Health checks detect overdue deadlines.

**Example:** Hundreds of ordinary recovery rows are pending when a booking enters its warning window. The warning lane reaches it immediately. A separate regression verified document cancellation at the frozen start and no duplicate cancellation case on a repeated run.

### F04 — The readiness worker waited on busy company locks

**Problem:** Waiting for a company advisory lock happened before the booking's `SKIP LOCKED` protection, so an unrelated company could be delayed behind it.

**Change:** Background readiness processing attempts both the shared gate and company lock without waiting, using the existing lock order. It skips a busy company and leaves its durable work queued. Interactive mutations retain their locking rules.

**Example:** An Admin operation holds company A's lock. A background readiness attempt returns `SKIPPED` promptly; it does not wait for the lock timeout. The held-lock regression verified this.

### F05 — Broad search overwhelmed the database and other screens

**Problem:** Search repeatedly normalized many fields and ranked/sorted approximately 100,000 bookings. Heavy search exhausted resources needed by ordinary booking screens.

**Change:** Booking-owned searchable text is maintained by database triggers and indexed. Current company, tour and tag names remain searchable after renaming. Reference/prefix matches and ordinary matches use separate bounded candidate paths, preserving ranking and cursor pagination. Protected passenger identity fields are excluded. Search has dedicated, bounded database capacity; exact-reference lookups have their own reserved lane. Known temporary capacity failures return a clear retry response instead of a generic HTTP 500.

**Example:** Searching for a guest matches names, hotel information and permitted notes. A Partner still cannot see another company's booking or an Admin-only note. Exact references remain available while broad searches are busy. Regressions verified company and assigned-staff restrictions, protected-field exclusion, changed booking/company text, ranking and complete pagination without duplicates.

The default approval-queue total now comes from the three indexed queue sources, with duplicate booking IDs removed. Company and assigned-staff restrictions remain enforced; filtered queues retain their original count path. A database regression compares the total with visible rows, including a booking qualifying through multiple sources. This addressed a further counting bottleneck found during sustained verification.

**Measured limit:** The tuned standalone broad-search query took approximately 8 ms in the controlled 100,000-booking fixture; this is database query time, not an end-to-end page-load promise. Rapid overload still produces bounded `SEARCH_BUSY` responses, with a retry message. Hardware limits remain relevant; this change does not imply unlimited concurrent capacity.

### F06 — Private file storage could hang or return confusing errors

**Problem:** Reads and deletion operations lacked explicit deadlines. Missing objects and denied storage access could appear as generic server errors.

**Change:** S3 reads, removal and a complete version-purge attempt have 20-second deadlines; uploads retain a 60-second bound. Download streams are cancelled and destroyed on abort and have a 20 MiB bound. Missing files receive a clear file-unavailable response; infrastructure/access failures receive a temporary-storage-unavailable response. Exact-key deletion of versions and delete markers is preserved.

**Example:** A storage provider stalls. The request ends with a retryable explanation instead of waiting indefinitely. Controlled S3 tests covered missing objects, denied access, stalled operations and exact-key version cleanup.

### F07 — Worker health could look healthy when cleanup or notification delivery failed

**Problem:** Two important jobs were absent from the required health checks.

**Change:** Document cleanup and operational notification delivery are required health signals, along with the new deadline job. The checker also detects overdue deadline work and delayed/security-mail failures. Newly queued short-lived security mail is given a short delivery window before an expiry-risk alert.

**Example:** The API responds normally, but notification delivery has failed. The operations check now fails and names that job. The regression verified a healthy control, both missing job signals and delayed security mail.

### F08 — Password-reset mail expired behind ordinary messages

**Problem:** Security and ordinary mail shared due-time ordering. A password-reset email could expire before its first delivery attempt.

**Change:** Newly queued mail stores classification and bounded priority. Security mail is claimed first; a reserved operational slot prevents starvation of booking notices. Legacy pending envelopes are classified in bounded recovery batches. Token expiry and live-access/revocation checks remain enforced.

**Example:** There are 120 ordinary emails and several reset emails waiting. The first four delivery slots go to security mail and the fifth to operational mail. Tests verified this ordering, legacy classification, unchanged expiry, retries and existing revoked-access/lease protection.

### F09 — A nonexistent Cairo clock time broke the calendar

**Problem:** Converting a time inside the spring clock-change gap threw an error that broke the whole requested calendar range.

**Change:** A nonexistent local time is classified explicitly. That date/time slot closes with a clear explanation; other valid time slots and calendar days still work.

**Example:** A tour uses 00:30 on a date when Cairo skips that local time. The calendar explains the clock change for that date, while the next day remains bookable. Unit tests covered mixed valid/invalid slots; a database regression verified the complete 42-day Partner calendar range.

### F10 — Warning messages threatened cancellation when the policy did not

**Problem:** A missing hotel/room detail, or a booking without document cancellation enabled, received text warning about automatic cancellation and fees.

**Change:** New warnings distinguish booking details from required documents. Automatic-cancellation language appears only when required documents are missing and the booking's frozen cancellation policy enables it. Unconditional fee threats were removed. The new message variants have Arabic, Polish and German defaults and are rendered through the notification/email localization paths.

**Example:** A booking missing only a hotel name asks the Partner to complete that detail. It does not tell them to upload documents or threaten cancellation. Existing historical audit text is retained.

### F11 — Private search text appeared in URLs and proxy logs

**Problem:** Searching for a passenger, phone number or reference put that text in a URL and reverse-proxy logs.

**Change:** Workspace search and pagination send the search text in POST bodies. Quick-search navigation uses a short-lived in-memory handoff, including keyboard navigation. New search URLs contain only non-sensitive category information. Legacy query parameters are removed after opening. Persistent recent searches and the cross-query result cache were removed. Caddy redacts search parameters and referrers from access/error logging.

**Example:** Opening full search for a passenger does not put the passenger's name in the address bar. A probe using the actual deployment Caddy configuration verified that synthetic query/referrer values were absent from its access and upstream-error logs.

### F12 — Login erased credentials entered before hydration

**Problem:** Controlled inputs could overwrite text typed or autofilled before JavaScript initialized.

**Change:** Login inputs preserve their DOM values, and submission reads those visible values through `FormData`. Recovery reads the current email field as well.

**Example:** A user types their email and password on a slow device before the page becomes interactive. The values remain and submit correctly. A browser test deliberately delayed scripts and verified both preservation and the submitted payload.

### F13 — Small navigation text failed contrast requirements

**Problem:** Low-opacity navigation labels were difficult to read. Broader browser checks also found a low-contrast user badge and timezone label.

**Change:** Navigation section labels use readable light/dark colors; the badge and timezone label were corrected. The existing layout is preserved.

**Example:** Admin staff and Partner staff can read the small section labels on the same screens they already use. Contrast checks covered all four roles, light/dark styling and multiple browser engines.

### F14 — Broken compressed JSON returned HTTP 500

**Problem:** Invalid compressed request bodies fell through to the generic server-error handler.

**Change:** Malformed compressed bodies and interrupted/invalid request sizes receive a clear HTTP 400. Unsupported body encodings/character sets receive HTTP 415. Payload-size protection remains in place.

**Example:** A client sends broken gzip data marked as JSON. It receives an invalid-request-body explanation, not a server-crash message. Actual HTTP tests verified malformed gzip and unsupported encoding responses without stack exposure.

### F15 — Resubmitting a stale draft said the booking was missing

**Problem:** The initial lookup filtered out already-submitted bookings, producing a misleading 404 for an authorized user.

**Change:** The authorized lookup distinguishes an existing submitted/changed booking from a missing or inaccessible booking. Stale submission returns a conflict asking the user to refresh. Transactional version/state protection remains in place.

**Example:** A Partner submits a booking in tab A and tries again from tab B. Tab B gets “already submitted or changed” with a refresh instruction. Another company still receives no information about that booking.

### F16 — The runbook contradicted the document-cancellation policy

**Problem:** Operational documentation claimed that missing information never caused automatic cancellation.

**Change:** The runbook distinguishes hotel/room details from an enabled frozen required-document cancellation policy. It documents cancellation at the frozen start, delayed-worker recovery before completion, and cancellation exclusions.

**Example:** An operator investigating a missing-document cancellation now finds an explanation matching the implemented booking policy.

### F17 — Browser fixtures and test setup were unreliable

**Problem:** Old selectors, duplicate fixture names and teardown attempts to delete the final workspace owner stopped useful tests. Simultaneous disposable migrations could also deadlock.

**Change:** The browser runner creates, verifies and finally drops an owned local schema. Fixtures retain owners/history until whole-schema teardown, use unique names and current controls, and preserve meaningful accessibility/privacy assertions. Disposable migrations serialize before Prisma's internal migration lock. A middleware test that now requires PostgreSQL was moved from the unit suite into integration coverage rather than weakening its assertions.

**Example:** Running the recovery/browser checks twice does not collide with previous products or try to remove a last owner. Current Partner controls are tested using their actual accessible names and behavior.

### F18 — A requested integration test could be silently skipped

**Problem:** A misspelled selected filename could be ignored while the runner exited successfully.

**Change:** Every explicit filename is normalized and checked against discovered tests before any selected test runs. Invalid names fail clearly; the selected file list is printed.

**Example:** Requesting one real file plus `DOES_NOT_EXIST.integration.test.ts` fails immediately in both unit and integration modes. A subprocess regression verifies that no real test runs first.

### F19 — Production dependencies had reported advisories

**Problem:** The audit reported 12 advisories across five dependency families.

**Change:** Next.js was updated to 16.4.1, Zod to 4.6.6 and Nodemailer to 10.1.4. Workspace overrides pin body-parser 2.4.0 and fast-uri 3.1.9. The lockfile and isolated Linux runtime were updated and application builds rerun.

**Example:** The updated production dependency scan reports zero advisories. This describes the scan at verification time; dependency security is an ongoing maintenance task.

### F20 — The animated selected-tab background was misplaced in RTL

**Problem:** The glider combined a logical start anchor with a physical left offset, placing it incorrectly in RTL layouts.

**Change:** Both positioning calculations use the same physical coordinate system. The active tab is observed for resizing, and direction/language changes trigger recalculation.

**Example:** Switching an Admin or Partner booking screen to Arabic keeps the highlight under the selected tab. Geometry checks covered four roles, 320/1280-pixel widths, both directions and Chrome/Edge/Firefox/WebKit.

### F21 — Concurrent large file transfers could kill the API

**Problem:** Individually permitted near-20 MiB files multiplied into enough concurrent buffers to exhaust a 768 MiB API container.

**Change:** All buffered file handlers share a two-transfer budget per API process, acquired before parsing and held through scanning, storage and response completion. Rejected admissions receive a clear retry response with `Retry-After`. Aborted clients do not free a slot while their handler still retains buffers. Transfers have an overall deadline.

**Example:** Forty users transfer large files together. The API admits a bounded number and asks the rest to retry, instead of crashing every booking screen. The controlled 768 MiB tests reached 40 uploads and 40 downloads without OOM; nine accepted uploads were subsequently downloaded and hash-verified.

## Verification and limits

The following verification completed locally on 27 October 2026. Evidence is retained in `artifacts/priorities-remediation-2026-10-27/`.

| Check | Result | Evidence |
| --- | --- | --- |
| Complete API unit suite | 247 passed; zero failed/skipped | `all-unit.log` |
| Targeted database integration coverage | 32 distinct passing test records across the latest regression run, shared/mail runs and explicit-selection check | `regressions.log`, `integration.log`, `selection-test.log` |
| Full selected authentication and stabilization browser suites | 21 passed | `browser.log` |
| Four-role navigation contrast and LTR/RTL geometry matrix | 16 successful role/browser cases across Chrome, Edge, WebKit and Firefox; each covers narrow/desktop widths and light/dark themes | `multibrowser.log`, `firefox-browser.log` |
| Search UI behavior | 14 passed | `search-ui.log` |
| Notification display and new localized warning variants | 4 passed | `notification-display.log` |
| Production application build | All 5 tasks succeeded; API rebuilt again after the approval-count change | `build.log`, `api-build.log` |
| API and web TypeScript checks; final lint | Passed | `final-types.log`, `lint.log` |
| Localization coverage | 8,563 messages, zero stale messages; 281 components/pages and 149 business values reviewed, zero untranslated code findings | `localization-check.log` |
| Proxy-route and API contract checks | 217 generated proxy routes verified; contract audit passed with zero unresolved mounts | `proxy-check.log`, `contracts.log` |
| Updated production dependency audit | Zero reported advisories | `dependency-audit.json` |
| Actual Caddy log privacy configuration | Passed: synthetic query/referrer markers absent; redaction present. Four HTTP 502 responses were expected from the intentionally unavailable fixture upstream | `caddy-privacy.json` |
| Large file uploads/downloads | Concurrency 1, 8, 16, 32 and 40 exercised with a valid 20,961,374-byte PNG; bounded admissions, no API OOM/restart. All nine accepted uploads subsequently downloaded and hash-matched | `upload-concurrency.json`, `download-concurrency.json`, `file-verification.json` |

The first Firefox matrix attempt failed to launch because of the existing local browser cache. A fresh isolated Firefox installation completed all four role cases. The successful matrix combines the 12 Chrome/Edge/WebKit cases with that Firefox rerun; the initial launch failures are retained in the evidence. Earlier intermediate test failures were investigated and corrected, rather than included in the final passing totals.

**Final sustained profile:** 20 active HTTP clients from 50 signed-in test accounts across all four roles, 20 SSE connections, 100,001 bookings and 100 tours. The active clients comprise 14 Partner Admins, one Partner staff member, four platform Admins and one platform staff member. The extra booking over the 100,000-booking seed is the large-file fixture. Initial business-message and unread-message counts were zero. Two API containers were each capped at 768 MiB/1 CPU; PostgreSQL at 1 GiB/1 CPU; the worker at 512 MiB/0.5 CPU. This profile uses 2.5-second think time and exact-reference search; rapid broad search is measured separately.

The final run completed **11,387 requests over approximately 10 minutes (603 seconds including in-flight completion)**, with zero HTTP errors, zero detected company/assignment access violations and all configured p95 targets met. Peak sampled API RSS was 372 MiB. Both APIs and the worker recorded zero restarts/OOM and exited cleanly when stopped. Evidence: `soak.json`, `soak-run.log` and the corresponding `*-state.json` files.

| Request group | Requests | p95 | Target |
| --- | ---: | ---: | ---: |
| Booking list | 4,600 | 196 ms | 1,500 ms |
| Summary | 4,600 | 191 ms | 1,500 ms |
| Exact-reference search | 837 | 191 ms | 750 ms |
| Booking detail | 1,157 | 184 ms | 2,000 ms |
| Approval queue | 193 | 311 ms | 2,500 ms |

**Rapid broad-search overload remains a capacity limit.** The separate one-minute mixed profiles use 250 ms between rounds. At 20 rapid clients, 210 broad searches succeeded and 9 received controlled `SEARCH_BUSY` responses; broad-search p95 across all responses was 1,201 ms. Lists, summaries, detail and approvals all returned HTTP 200. At 100 rapid clients sharing 50 sessions, 165 broad searches succeeded and 136 received controlled `SEARCH_BUSY` responses. All 825 list, 825 summary, 301 detail and 44 approval requests returned HTTP 200, with no detected access faults or API OOM/restarts. Ordinary-screen p95 under that overload ranged from approximately 4.2 to 7.2 seconds. This establishes graceful rejection and improved availability under the tested overload; it does not establish fast screens at arbitrary traffic. Three subsequent readiness checks returned HTTP 200, but three requests do not establish a latency distribution. Evidence: `burst-profile.json`, `burst-profile-run.log`.

The earlier 15-minute diagnostic run after reference-lane isolation had zero HTTP/access errors but missed the approval p95 target (2,603 ms versus 2,500 ms). It is retained as `soak-before-approval-count.json` and is not counted as an all-targets pass. The final 10-minute run above followed the approval-count fix. The historical pre-fix two-hour audit is not a post-fix endurance certificate; a new multi-hour run was not completed by this remediation.

Runtime logs also contain a PostgreSQL-client deprecation warning about overlapping `client.query()` calls on a pinned connection. The current driver queues these operations and the ownership-loss regression passes. Adapting the pinned executor before a future pg 9 upgrade remains dependency-maintenance work; this warning is not represented as an eliminated runtime warning.

**Hotel-name clarification requested during closeout:** Hotel name was already required when a Partner submits a booking. The form labels it required, rejects empty/whitespace values and focuses the field with “Please enter the hotel name.” The API independently rejects submission and confirmation without a nonblank hotel name. An unfinished draft can still be saved without it. This was checked without changing hotel behavior. “Stronger navigation contrast” means the small sidebar section headings are darker in light mode and lighter in dark mode so they are easier to read.

**Release preparation:** Three additive migrations accompany this change: `20261027090000_operational_deadline_and_mail_priority`, `20261027093000_booking_search_documents` and `20261027100000_booking_search_priority_indexes`. They were applied to disposable databases during verification. Existing deployment migration procedures must apply them before running the updated application. The search migration builds/backfills a derived search table; use the normal staged rollout and allow database capacity for that backfill. No production schema or deployment was changed.

**Cleanup completed:** The remaining two owned containers, private volume and private network were removed with ownership-label checks. The exact owned local test schema was dropped through the marker-checked cleanup helper. Runtime credential files and the isolated Firefox cache were removed after path checks. Original project services remain running. The incidental generated `next-env.d.ts` change was restored from the baseline, and the web TypeScript check passed again. Hash comparison confirms `booking-dialog.tsx` is unchanged from the baseline. Evidence: `cleanup.json`, `closeout.log`, `final-web-types-restored.log`, `changes.json` and the compact `final-results.json`.

The six separately discussed additional areas were not represented as completed by this work: off-site backup recovery, a redesigned operations interface, deeper structural file validation, the autumn repeated-hour product policy, Docker build-context hygiene, and certification against real deployment infrastructure/devices. No production deployment was performed. No test can establish the absence of every possible defect or unlimited scalability.
