**Final nonfinancial audit of priorities 1–7 — 27 October 2026**

**Completed audit: 21 finding groups.** The two-hour API profile passed; the separate heavy-search and document stress profiles exposed failures. Findings distinguish reproduced product bugs, measured capacity limits, test/documentation defects, proposed improvements and external verification gaps. Application source was not fixed in this audit. Finance and payment correctness were excluded. The unmodified worker scheduler ran against synthetic data; its finance jobs were not assessed.

**Docker recovery and endurance result**

The old interrupted audit was not counted as a successful endurance test. After Docker recovered, the previous four owned test schemas and two restore databases were cleaned successfully. A fresh isolated PostgreSQL server and private file volume were created for this rerun. The original application containers were left running.

The new profile uses 100,018 initial bookings, 102 tours, 50 test accounts spanning all four roles, **20 active HTTP clients**, 20 SSE connections, two API containers and the actual worker scheduler. The active 20 comprise 14 Partner Admins, one Partner staff member, four platform Admins and one platform staff member. It uses 2.5-second think time and exact-reference search; broad-search and heavy document stress are separate profiles. Initial business messages and unread message notifications were both zero; this is not the earlier 20,000-unread-message profile. Operational notifications/mail were generated during recovery.

Resource caps: PostgreSQL 1GiB/1 CPU; each API 768MiB/1 CPU; worker 512MiB/0.5 CPU. Swap is disabled for the capped application/database containers. Current compiled source outputs and migrations were mounted into a cached Node 24.21.0 Linux runtime with matching package versions. Test configuration disables platform MFA and FX and uses local Mailpit/private storage; this does not certify a full production deployment or cloud failover.

An initial audit-driver warmup passed an invalid worker port (0) and failed validation before job processing. It was corrected, all timed components were recreated, and the actual two-hour clock started at 00:40 UTC. Warmup failures were retained separately and excluded from the real run.

The cached runtime image's inherited Docker health check targeted port 4000, while these test APIs used dedicated ports and the worker did not expose HTTP. That inherited flag was not an audit gate; the harness used the configured-port /ready check and the actual worker health command separately. Later document containers disable the inherited image check. Production Compose defines its own correct API/worker checks. No claim of an all-green production container health matrix is made.

Actual HTTP workload duration: **7202.9 seconds**. Requests: **131,577**. Detected HTTP/scope faults: **0**. Configured endurance gate: **PASS**. Budget failures: [].

| Request | Count | p95 | p99 | HTTP errors |
| --- | ---: | ---: | ---: | ---: |
| list | 53,259 | 404ms | 786ms | 0 |
| summary | 53,259 | 484ms | 849ms | 0 |
| exactSearch | 9,599 | 207ms | 491ms | 0 |
| detail | 13,321 | 303ms | 673ms | 0 |
| approvals | 2,139 | 1914ms | 2891ms | 0 |

Container observations, restarts, OOM state and worker shutdown are preserved in operations-observations.json and worker-final.json. Peak sampled Docker working memory: {"worker":176.4,"api":292.1} MiB. API /metrics RSS and Docker working memory use different accounting and are reported separately. Resource samples do not prove absence of every possible leak.

Endurance worker final state after stopping: exit 0, OOM=false, restarts=0. A nonzero exit during shutdown is reported separately from HTTP failures during the timed run.

Late-run SSE lease observations: {"samples":38,"firstAt":"2026-10-27T02:02:03.999Z","lastAt":"2026-10-27T02:39:08.097Z","minActiveLeases":20,"maxActiveLeases":20}. These are active renewable server leases, not a per-event delivery receipt. The actual worker health command during recovery exited 1 with aged_mail, correctly flagging the email backlog. A passing HTTP/resource gate therefore does not mean that operational queue deadlines or all health checks pass.

**Fresh stress results**

The fresh mixed broad-search profiles were run separately after endurance, with two capped API containers, a fresh worker and live streams. Each phase issued work for 60 seconds, with 250ms between rounds; in-flight completion extends the reported elapsed time. The 100 logical clients share 50 account sessions, as multiple tabs can. They differ from the earlier compound test and the slower-paced endurance profile, so the measurements should be compared with those conditions in mind.

**20-client mixed search** (20 active clients, 63.6 seconds including in-flight completion):

| Request | Count | HTTP statuses | p95 |
| --- | ---: | --- | ---: |
| summary | 201 | 200: 201 | 4052ms |
| list | 201 | 200: 201 | 4543ms |
| broadSearch | 73 | 200: 73 | 20100ms |
| detail | 73 | 200: 73 | 7105ms |
| approvals | 6 | 200: 6 | 6106ms |

**100-client mixed search burst** (100 active clients, 89.2 seconds including in-flight completion):

| Request | Count | HTTP statuses | p95 |
| --- | ---: | --- | ---: |
| summary | 388 | 200: 387; 500: 1 | 15044ms |
| list | 388 | 200: 386; 500: 2 | 16347ms |
| broadSearch | 190 | 200: 56; 500: 127; 503: 7 | 25689ms |
| detail | 190 | 200: 64; 500: 62; 503: 64 | 17582ms |
| approvals | 22 | 200: 22 | 15596ms |

Readiness screens: {"readiness_NEXT_7_DAYS":{"requests":1,"statuses":{"200":1},"p50Ms":2495,"p95Ms":2495,"p99Ms":2495,"successfulP95Ms":2495},"readiness_TODAY":{"requests":1,"statuses":{"200":1},"p50Ms":3317,"p95Ms":3317,"p99Ms":3317,"successfulP95Ms":3317},"readiness_DIAGNOSTICS":{"requests":1,"statuses":{"200":1},"p50Ms":3318,"p95Ms":3318,"p99Ms":3318,"successfulP95Ms":3318}}. Detected scope faults: 0. Per-status success latency and any Retry-After values are retained in burst-profile.json; a controlled HTTP 429 is classified separately from a server failure.

The valid image was 20,961,374 bytes (2790×2500), within the 20MiB limit. The controlled clean scanner delayed responses by ten seconds.

| Concurrent uploads | HTTP outcomes | API running afterward | OOM recorded |
| ---: | --- | --- | --- |
| 1 | 201: 1 | true | false |
| 8 | 201: 8 | true | false |
| 16 | 0: 16 | false | true |

Registered documents: 9. Probe error: none.

A separate API container served the same-sized registered file. Client bodies were consumed incrementally and checked by SHA-256.

| Concurrent downloads | Completed HTTP outcomes | Hash-verified complete files | API OOM |
| ---: | --- | ---: | --- |
| 1 | 200: 1 | 1 | false |
| 8 | 200: 8 | 8 | false |
| 16 | 200: 16 | 16 | false |
| 32 | 0: 32 | 0 | true |

A status of 0 in these stress artifacts means a transport/body failure, not a real HTTP status. Recovery evidence is in upload-recovery.json. Initial upload evidence used a smaller scanner fixture and returned eight controlled scanner-unavailable responses before its API OOM. That run is preserved in upload-concurrency-initial.json; the verified rerun increases scanner-fixture capacity, records its state, and corrects an audit-client listener warning. These harness distinctions are not application defects.

**Browser and test evidence**

A fresh isolated Firefox 155 installation closed the launch gap: **29 passed and 2 failed across 31 executions**. Its two failed assertions are the sensitive-query privacy expectation and shared navigation contrast. Its observation probes also reproduced early-login input loss and RTL tab misalignment. The user's existing browser cache was left unchanged.

The fresh matrix ran Chromium 153.0.8010.12, WebKit 26.6 and Edge 156.0.4314.42: **81 executions, 73 passed and eight failed**. This is not a fully passing matrix. Three failures are contrast assertions. Two are the explicit sensitive-query privacy expectation; the same persistent query was independently recorded in all three engines. The Edge legacy privacy case raced past that assertion and failed at a removed recent-search control. Two WebKit failures were limited to a delayed-script login fixture (input not visible) and a first-attempt booking-dialog interaction. The booking-dialog follow-up passed three consecutive WebKit mobile/RTL repeats. These fixture/intermittent results are not promoted into consistent product defects.

All **32 four-role booking visibility/basic keyboard/layout checks** at 320px and 1280px passed across the four engines. Their recorded checks found no document-width overflow; selected Arabic/RTL interactions also ran. These are bounded smoke checks, not complete accessibility or every-page coverage. Firefox coverage was completed using the fresh audit-only installation. Physical Safari/mobile devices and real screen readers were not tested.

One initial WebKit Arabic observation reported overflow immediately after navigation. Four stabilized follow-up visits had document width 320px at a 320px viewport; one began at 328px before settling. A persistent overflow bug was not established. The investigation separately found F20: the selected-tab highlight missed its selected button in all 32 RTL role/width/engine configurations, both initially and after changing tabs; all 32 LTR controls aligned. The corrected geometry-collection drivers completed 16 cases across the four engines, each covering four configurations. Its initial live-locator assertion mistake is retained in rtl-tabs-results.json and is not classified as a product failure.

The separate-process suite passed **14/14** on the rerun. Completion poisoning, lock loss, company-lock wait, false cancellation wording and false-healthy monitoring were rechecked. The previously omitted passenger-privacy integration file was correctly selected and passed; it tested masked reads, scoped password verification for reveal and immutable auditing. Earlier builds, 34 unit records and 83 integration records remain prior-run evidence; they were not all rerun as one new suite.

Evidence folders: [new rerun artifacts](D:/project/artifacts/all-priorities-reaudit-2026-10-27) and [original audit artifacts](D:/project/artifacts/all-priorities-audit-2026-10-26). Findings below cite original evidence unless explicitly labelled new. No universal “all scenarios contain no bugs” conclusion is made.

**F01 — Completion processing stops behind one damaged booking. High; reproduced.**

The completion worker processes candidates sequentially without isolating each candidate's failure. A confirmed booking with document cancellation enabled and an invalid frozen requirements structure throws before completion. Two repeated worker invocations failed on it; the healthy booking behind it remained unfinished.

Example: one historical booking has malformed requirements data. Other tours have ended, but their bookings stay unfinished because each worker run stops at the damaged record.

The fix should retain that booking for Admin attention and continue processing other candidates, while preserving the cancellation-before-completion rule for the damaged booking. Repeated failures must not make every later booking wait.

Evidence: `fault-probes.json`, `COMPLETION_POISON_RECORD`; [completion loop](D:/project/apps/api/src/modules/bookings/booking-operational-completion.service.ts:78).

**F02 — Losing the job-lock connection does not stop the old job. High reliability risk; overlap reproduced.**

The scheduler holds exclusivity on a dedicated PostgreSQL connection. If that connection dies, PostgreSQL releases its advisory lock, but the callback continues using other connections. The implementation checks the recorded connection error only after the callback finishes. A second invocation acquired the same lock while the first callback was still active.

Example: a worker loses just its lock connection during a network disturbance. Another worker starts the same job while the original is still doing work. This probe demonstrated overlapping callbacks, not duplicate customer messages or corrupt bookings; domain-level idempotency still protects several actions.

The improvement should cancel lost-ownership work and/or fence its commits and external side effects with a valid ownership generation. Reconnection alone must not allow an old owner to keep acting.

Evidence: `JOB_LOCK_LOSS_ALLOWS_OVERLAP`; [exclusive job wrapper](D:/project/packages/database/src/client.ts:35).

**F03 — Warnings and automatic cancellation wait behind bulk recovery work. High under recovery load; both reproduced.**

Readiness work is ordered by nextAttemptAt, with at most 500 evaluations per default run. A large older recovery queue stays ahead of newly due operational boundaries. The fresh warning probe remained pending, attempts=0, with no deadline-warning event more than six minutes after its 12-hour boundary.

The additional cancellation probe enabled document cancellation, froze a valid required-document policy, and scheduled a Tour Time Slot two minutes ahead. A rolled-back control evaluation cancelled it correctly. The real scheduled worker then left it active with no cancellation case and zero attempts for 361,585ms after the Tour Time Slot. Explicit re-evaluation subsequently cancelled it. The first explicit invocation encountered a serializable write conflict; that log was retained, and the next invocation succeeded. No finance/payment correctness assertion was made.

Example: after a recovery, thousands of future bookings need routine checks. A booking's document deadline arrives now, but its warning and automatic cancellation wait behind those routine records. Admin and Partner see an active booking after its intended cancellation boundary.

Schedule by operational urgency as well as retry order, reserve capacity for due warnings/cancellations, and expose deadline lateness. Retain durable recovery and per-record retry handling rather than discarding the backlog.

Evidence: new deadline-queue-probe.json, cancellation-deadline-probe.json and cancellation-recovery.json; [readiness batching](D:/project/apps/api/src/modules/bookings/booking-readiness-processing.ts:120).

**F04 — The readiness worker can wait on a company lock before reaching SKIP LOCKED. Medium scalability limitation; reproduced.**

Readiness first acquires a company-wide advisory lock and only then asks for the booking row with `SKIP LOCKED`. Holding that company lock for 700ms kept the readiness call waiting; the fresh isolated follow-up took about 1,215ms. The SQL row-lock instruction works, but it does not bypass this earlier lock.

Example: someone edits one booking while the worker evaluates another booking for the same Partner. The worker can wait even though the second booking row is free.

Consider a nonblocking ownership attempt for background work, followed by a durable reschedule. Keep the established lock order and business consistency; blindly moving/removing the lock would create other risks.

Evidence: `READINESS_SKIP_LOCKED_WAIT`; [lock before row claim](D:/project/apps/api/src/modules/bookings/booking-readiness-processing.ts:79).

**F05 — Rapid broad-search traffic slows screens and produces server failures. High; remeasured in capped containers.**

This follow-up ran separately after endurance, using two 768MiB/1-CPU APIs, a 512MiB/0.5-CPU worker, PostgreSQL at 1GiB/1 CPU, about 100,000 bookings and 20 live streams. Both phases issued work for one minute, with 250ms between rounds. The 100 logical clients reused 50 sessions. This is substantially more intensive than the 2.5-second-think-time endurance profile.

With 20 rapid clients, all responses were 200, but p95 was 20,100ms for broad search, 7,105ms for detail, 4,543ms for booking lists, 4,052ms for summary and 6,106ms for approvals (only six approval samples).

| 100-client request | Count | Failed responses | Overall response p95 |
| --- | ---: | --- | ---: |
| Broad search | 190 | 127 HTTP 500 + 7 HTTP 503 | 25,689ms |
| Booking detail | 190 | 62 HTTP 500 + 64 HTTP 503 | 17,582ms |
| Booking list | 388 | 2 HTTP 500 | 16,347ms |
| Summary | 388 | 1 HTTP 500 | 15,044ms |
| Approval queue | 22 | None | 15,596ms |

There were no detected company/assignment scope faults. Three readiness-screen requests after the burst returned 200 in roughly 2.5–3.3 seconds; those three observations are not a distribution benchmark. The earlier compound burst independently found pool timeouts and server failures; its original measurements remain in the initial audit.

Example: busy staff search a common guest-name fragment while the worker clears a backlog. Some searches and booking-detail screens fail; others take many seconds. A small returned page does not ensure a cheap search query.

Profile plans, improve search construction/indexing, bound expensive concurrency and budget database connections across processes. Recognized temporary saturation should return controlled retry guidance. Merely increasing every pool or the page-size limit is not sufficient.

Evidence: new burst-profile.json and capped API logs; [search construction](D:/project/apps/api/src/modules/search/search.service.ts:34), [pool defaults](D:/project/packages/database/src/client.ts:16).

**F06 — Private-storage operations can stall and return unhelpful errors. Medium; reproduced with controlled S3 endpoints.**

Uploads have a 60-second abort signal, but get/remove/version-list/version-delete do not have equivalent explicit application deadlines. In the new probe, both an actual S3 SDK read and a purge were still pending after 45,005ms; the harness then closed the fixture endpoint to release them. This establishes the missing application deadline, not an indefinite production outage.

The download API was also exercised through an authorized Partner account against controlled S3 responses. Both AccessDenied and NoSuchKey became HTTP 500 with “An unexpected error occurred.” The real file contents and the provider's internal details should remain private, but the user needs useful recovery guidance.

Example: a Partner clicks Download after a file has disappeared or storage permissions have broken. The operation either waits too long or shows a generic error with no useful next step.

Add bounded operation/body/connection deadlines and abort handling, preserve durable cleanup retries, and map known missing-object/provider failures to controlled 404/503-style application responses with safe messages. A storage access denial must never bypass booking permissions.

Evidence: new `storage-deadline-probe.json` and `storage-api-errors.json`; [S3 operations](D:/project/apps/api/src/modules/bookings/booking-document-storage.ts:80).

**F07 — Worker health can pass while two important jobs are failed. High monitoring defect; reproduced.**

The worker health check's required-job list omits `booking_document_cleanup` and `booking_operational_notifications`. Both were marked failed with 99 consecutive failures in the isolated probe, while other required jobs were current. The health command exited 0 and reported `ok: true`.

Example: document deletion and booking warnings stop working, but the container health check remains healthy.

Include both jobs, test their freshness and failure state, and ensure the monitor distinguishes disabled jobs from missing/stopped jobs.

Evidence: `HEALTH_OMITS_TWO_CRITICAL_JOBS`; [health job list](D:/project/apps/api/src/scripts/check-operations.ts:17).

**F08 — A password-reset email expired without a delivery attempt. High; now reproduced to expiry.**

Security and routine operational mail share the same due-time/id-ordered outbox. The default worker drains up to 20 messages every 15 seconds, about 80/minute when SMTP is fast and no other trigger contributes. Bulk recovery created messages faster than this drain capacity.

A synthetic Partner reset request returned HTTP 200 at 00:46:28 UTC, with 8,194 messages already pending. Its mail expired at 01:36:28 UTC. At 01:37:32 UTC the stored state was EXPIRED, attempts=0, sentAt=null. The worker and controlled SMTP service remained running. This closes the earlier interrupted observation: expiry before the first attempt was directly observed in this rerun.

Example: a Partner forgets their password during a large recovery backlog. The site accepts the reset request, but the email never reaches them because it expires behind ordinary booking notices.

Give security mail reserved/priority capacity, keep provider-safe throughput, and alert before oldest security-mail age approaches token expiry. Continue rejecting expired tokens rather than sending expired links.

Evidence: new `security-queue-probe.json` and `operations-observations.json`; [outbox ordering](D:/project/apps/api/src/mail.ts:274), [scheduler](D:/project/apps/api/src/operational-jobs.ts:63).

**F09 — A nonexistent DST time breaks availability and a whole calendar range. Medium/high scheduling defect; reproduced.**

For an Africa/Cairo tour with a 00:30 slot, 29 April 2027 returned HTTP 200. On 30 April 2027, that local time does not exist in the runtime's timezone data and availability returned generic HTTP 500. A preview covering 28–29 April succeeded; extending the same range through 2 May caused the complete preview to fail.

Example: Admin previews a week containing the spring clock change. One invalid slot prevents the otherwise valid days from loading for Admin/Partner planning.

Represent the affected date/slot as unavailable with a clear timezone explanation, and keep the rest of the calendar usable. Reject invalid schedule/date combinations with a controlled validation response.

Evidence: `dst-probes.json`; [conversion](D:/project/apps/api/src/modules/catalog/product-availability.service.ts:232), [calendar evaluation](D:/project/apps/api/src/modules/catalog/partner-booking-dates.service.ts:91).

**F10 — The missing-details warning can threaten cancellation when that policy is disabled. Medium UX defect; reproduced.**

A booking with `documentCancellationEnabled=false` and only a missing hotel name still received a warning instructing the user to upload documents to avoid automatic cancellation and fees. The cancellation condition itself correctly checks the flag and missing-document kind; the warning text does not.

Example: a Partner needs to add a hotel name. The notice instead tells them to upload documents and warns of cancellation, although the booking's policy will not do that.

Generate the message from the actual missing items and frozen cancellation policy. A hotel/room reminder should identify the relevant field; cancellation language should appear only where the enabled policy applies.

Evidence: `WARNING_FALSE_CANCELLATION_THREAT`; [warning and cancellation conditions](D:/project/apps/api/src/modules/bookings/booking-readiness-processing.ts:48).

**F11 — Sensitive search terms persist in URLs and edge logs. Medium privacy defect; reproduced.**

Search updates the browser URL with the query. The actual production Caddy configuration, run with a controlled local upstream, preserved a synthetic private search term in `/search?q=...` and `/api/partner/search?q=...` logs. Reset query/path tokens and referrer contents were correctly redacted in the same test.

Example: an operator searches a guest's phone number. That value can remain in browser history, copied URLs and edge logs even after the operator leaves search.

Redact sensitive query parameters from logs and keep personal free-text search out of persistent navigation by default. Preserve safe shareable filters where appropriate. Continue enforcing role/company scope on results.

Evidence: `proxy-probes.json`, `proxy-access.log`, targeted browser URL assertion; [URL update](D:/project/apps/web/components/search-workspace.tsx:17), [edge log configuration](D:/project/deploy/Caddyfile).

**F12 — Typing before login hydration can erase the email address. Medium UX defect; reproduced in Chromium, Edge and Firefox.**

With application JavaScript delayed, the visible email input accepted text before React attached its handlers. After hydration and a password edit, the email became blank. The independent probe needed no database. The fresh probes reproduced this in Chromium, Edge and Firefox. The WebKit delayed-script probe could not reach a visible input, so that engine is not claimed as a reproduction.

Example: on a slow connection a user quickly enters their email and password. The form later says the email is missing because the initial text was lost.

Preserve pre-hydration/autofilled values, or keep editable controls unavailable until they can retain input reliably. Add an early-input regression test rather than relying only on fast page loads.

Evidence: `login-hydration-probes.json`, `early-login-chromium.png`; [controlled form state](D:/project/apps/web/components/login-form.tsx:30).

**F13 — Small navigation labels have insufficient contrast. Medium accessibility defect; detected across all four roles and four engines.**

Axe flagged shared navigation section labels at approximately **3.46:1**, below the reported **4.5:1** requirement for that small text. Observed examples include Command Center and Commercial & Catalog. The rerun detected the shared navigation issue across Admin, Admin staff, Partner Admin and Partner staff on desktop in Chromium, WebKit, Edge and Firefox.

Example: a user with reduced contrast sensitivity has difficulty reading the 10px section labels even though the links are present.

Darken the light-theme text/increase effective contrast and review small-text readability in both themes and narrow layouts. Keep keyboard/focus checks alongside automated scans.

Evidence: `browser-focused-results.json` and `contrast-evidence.json`; [shared shell](D:/project/apps/web/components/app-shell.tsx).

**F14 — Malformed compressed JSON is reported as an unexpected server failure. Medium validation defect; reproduced.**

Two gzip trailing-data probes against the actual application middleware returned HTTP 500 with an internal-error response. Logs identified `Z_DATA_ERROR`. The six limited compression probes did not terminate the server; no crash exploit was demonstrated.

Example: a malformed compressed request reaches a public/unmatched path. The client receives “An unexpected error occurred” instead of a clear invalid-body/unsupported-encoding response, and monitoring records a server failure.

Map known decoding/input errors to a controlled 400/415 response without exposing driver details. Separately update the affected body-parser dependency in F19.

Evidence: `parser-probes.json`, `parser-gzip-0.log`; [JSON middleware](D:/project/apps/api/src/app.ts:220), [error handler](D:/project/apps/api/src/app.ts:132).

**F15 — Resubmitting an existing booking can incorrectly say it was not found. Low UX defect; deterministic stale-form reproduction.**

The fresh concurrent-process suite passed 14/14 cases; its earlier rare parallel 404 did not recur in that sample. A separate sequential stale-form probe did reproduce the confusing response: an authorized GET of the submitted booking returned 200, then its old draft-submit endpoint returned 404 “The booking was not found.” The booking remained SUBMITTED at the same version. No duplicate submission or data loss was observed.

Example: a Partner has the same draft open in two tabs. The first submits it. The second tab later submits and suggests the booking disappeared, even though it is visible in Submitted bookings.

Return an already-submitted/stale-state response for a booking that the current user is authorized to see. Preserve 404 behavior for genuinely absent or inaccessible bookings.

Evidence: new `native/multiprocess-results.json` and `native/resubmit-proof.json`.

**F16 — Operations documentation contradicts the enabled document-cancellation policy. Medium documentation issue; source confirmed.**

The runbook says missing information never causes cancellation, while its later workflow section and current code describe cancellation for missing required documents when enabled. These statements need to distinguish missing hotel/room details from required-document policy and its frozen flag.

Example: an operator follows the early paragraph expecting a missing-document booking to complete normally, while the enabled policy cancels it at the tour time slot.

Align the runbook, UI help, warnings and operational training with the actual policy. This is not a recommendation to remove the authorized cancellation feature.

Evidence: [early runbook statement](D:/project/docs/operations-runbook.md:19), [later workflow section](D:/project/docs/operations-runbook.md:88), F10.

**F17 — Legacy browser fixtures leave important coverage unreliable. Medium test-maintenance gap; confirmed.**

The recovery fixture's teardown tries to delete the last workspace owner, which the current safeguard correctly rejects. Other tests expect the retired `#live-search-input` or collide with repeated product/language names after unsuccessful cleanup. The repository already documents the legacy full browser suite as advisory. These failures must not all be classified as product bugs or silently counted as passing coverage.

Example: a green recovery interaction is followed by a teardown failure, or a booking-dialog test stops at duplicate fixture cards before testing the dialog.

Use correctly owned fresh schemas/fixtures, stable unique locators and current UI contracts. Keep genuine assertions, including contrast/privacy expectations, rather than weakening them to make the suite green.

Evidence: `browser-initial-results.json`, `browser-focused-results.json`, `browser-summary.log`, [known browser-suite limitation](D:/project/docs/known-issues.md).

**F18 — An explicitly selected integration test can be silently skipped when its path is wrong. Medium audit/test reliability defect; reproduced.**

The integration runner was invoked with one real test and a nonexistent `DOES_NOT_EXIST_AUDIT.integration.test.ts`. It exited 0 after the two records in the real file passed. Unit-mode selection does reject the missing path, so the problem is specifically the targeted integration path.

Example: someone asks to run a privacy test using a misspelled path. Other selected tests pass, and the command appears successful although the privacy file never ran. This happened to the initial passenger-privacy selection. The correct passenger-privacy file was subsequently run and passed in isolation, but the runner defect remains unfixed.

Validate every explicitly selected path before execution and report selected versus executed files. Keep automatic full-suite enumeration and existing failure gates.

Evidence: `missing-integration-probe.json`; [selection and execution](D:/project/scripts/test-api.mjs:28).

**F19 — Production dependencies have current security advisories. High maintenance priority; scan verified, application applicability triaged.**

The current `pnpm audit --prod --json` returned **12 advisories: 2 critical, 3 high, 5 moderate and 2 low**, across five package families. These are advisory counts, not 12 independently demonstrated attacks. The runtime/build checks found:

| Package | Installed | Minimum patched version reported | Applicability in this audit |
| --- | --- | --- | --- |
| Next.js | 16.3.8 | 16.4.1 | Three flags. The SVG/image advisory's Sharp workaround is already present at 0.35.5. The build has Cache Components disabled and zero compiled Server Actions, so the other two advisories' named feature conditions were not found. Upgrade the pinned framework anyway. |
| Zod | 4.6.5 | 4.6.6 | Validation resource-consumption advisory. Application body/collection limits provide bounds, but a version patch and bounded validation regression tests remain appropriate. No application OOM was demonstrated. |
| body-parser via Express | 2.3.0 | 2.4.0 | Default decompression is enabled in the application. Vendor describes a compressed-body process-crash risk. Limited local probes found F14 but did not reproduce a crash. |
| Nodemailer | 10.0.13 | 10.1.4 | Three address-parsing advisories. Strict application email validation narrows exposure; no misdelivery of customer email was demonstrated. |
| fast-uri via Prisma tooling | 3.1.8 | 3.1.9 | Four URI-normalization advisories in the installed dependency graph. A live application route exercising these vulnerable operations was not established. |

Update pins and lockfile together, retain the Sharp override until the resolved graph is checked, and rerun auth, validation, mail, builds and the release gate. No dependency upgrade was applied during this audit.

The complete advisory list is preserved in `dependency-triage.json` and `dependency-audit.json`:

| Advisory | Package | Scanner severity |
| --- | --- | --- |
| [GHSA-2464-fhr4-w9xw](https://github.com/vercel/next.js/security/advisories/GHSA-2464-fhr4-w9xw) | Next image/SVG upstream library | Critical |
| [GHSA-673q-mjm6-r5xr](https://github.com/vercel/next.js/security/advisories/GHSA-673q-mjm6-r5xr) | Next cached typed-array functions | Critical |
| [GHSA-p3m5-59mp-jv5r](https://github.com/vercel/next.js/security/advisories/GHSA-p3m5-59mp-jv5r) | Next Server Actions | High |
| [Zod fix discussion](https://github.com/colinhacks/zod/pull/6652) / [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) | Zod collections | High |
| [GHSA-27r3-jxmh-p828](https://github.com/expressjs/body-parser/security/advisories/GHSA-27r3-jxmh-p828) | body-parser compressed requests | High |
| [GHSA-8c8m-p3m8-cjg8](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-8c8m-p3m8-cjg8) | Nodemailer nested comments | Moderate |
| [GHSA-m943-m63m-w62w](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-m943-m63m-w62w) | Nodemailer address groups | Moderate |
| [GHSA-85x2-q946-cp5h](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-85x2-q946-cp5h) | Nodemailer quoted local parts | Moderate |
| [GHSA-w74x-v6f9-j3xg](https://github.com/fastify/fast-uri/security/advisories/GHSA-w74x-v6f9-j3xg) | fast-uri encoded schemes | Moderate |
| [GHSA-wjr9-j795-jxcr](https://github.com/fastify/fast-uri/security/advisories/GHSA-wjr9-j795-jxcr) | fast-uri host canonicalization | Moderate |
| [GHSA-xhq7-xmqj-769h](https://github.com/fastify/fast-uri/security/advisories/GHSA-xhq7-xmqj-769h) | fast-uri path equivalence | Low |
| [GHSA-333x-w4r6-6crp](https://github.com/fastify/fast-uri/security/advisories/GHSA-333x-w4r6-6crp) | fast-uri suffix schemes | Low |

**F20 — The selected booking-tab highlight is misplaced in Arabic/RTL. Medium UX/accessibility defect; reproduced.**

The shared AnimatedTabs component anchors the highlight at logical start-0 but moves it using a physical left offset. In RTL, the origin is the right edge and the positive left translation moves the highlight away from the selected button. Measurements compare English/LTR with Arabic/RTL across all four roles, 320px/1280px widths and Chromium/WebKit/Edge/Firefox. The selected state/filter action changes, but the background does not overlap its selected tab in the RTL cases; the LTR controls align correctly. White selected text can become difficult to read on the unhighlighted light background.

Example: a Partner opens Arabic Bookings and selects Confirmed. The filter applies, but the colored indicator is outside the selected button, so the current filter is hard to identify. The same booking-status component affects Admin and staff views.

Use a consistent physical coordinate origin or calculate direction-aware logical movement. Verify both initial selection and tab changes in LTR/RTL, both themes and narrow/desktop layouts. Check other users of the shared component, including approval/tour tabs, during the fix; those other pages were not all measured in this follow-up.

Evidence: new rtl-tab-observations-*.json and rtl-tabs-verified-results.json; [offset measurement](D:/project/apps/web/components/ui/animated-tabs.tsx:85), [logical origin and transform](D:/project/apps/web/components/ui/animated-tabs.tsx:121).

**F21 — Concurrent near-limit document uploads and downloads can exhaust the API container. High availability issue; reproduced under the stated stress profile.**

The API container used the production default 768MiB limit. A single valid PNG just below the configured 20MiB maximum uploaded successfully. During the concurrent profile, the first recorded container OOM occurred at 16 simultaneous uploads, with these HTTP outcomes: {"0":16}. The controlled clean scanner delayed its responses by ten seconds. In this verified rerun it had 256MiB/1 CPU and remained running with no OOM in every recorded phase, including the API failure. The single upload and all eight requests in the eight-upload phase returned 201. This is a deliberately demanding admitted-upload scenario, not a claim that ordinary single uploads fail or that malware bypassed scanning.

A separate download profile verified exact file hashes at concurrency 1, 8 and 16, then recorded an API OOM at 32 simultaneous downloads with {"0":32} outcomes. Downloads do not use the upload scanner. The verified upload run also records the controlled scanner container state for every phase, so scanner-fixture failure can be distinguished from API memory exhaustion.

The request parser and scan/encryption/storage/download path retain file buffers while requests are in progress. The route's hourly rate limit does not provide a concurrent memory budget. The kernel's OOM state is stronger evidence than estimating failure from a Windows process working set.

Example: several staff upload large permitted documents together while the scanner takes several seconds. The API exceeds its container memory budget and in-flight requests fail abruptly, rather than receiving clear busy/retry guidance.

Add bounded upload admission before buffering/scanning, include per-process memory and scanner capacity in the budget, and provide controlled retryable responses for capacity limits. Consider streaming where feasible; keep the mandatory clean-scanner verdict and durable upload-intent cleanup. Increasing the memory limit alone does not bound concurrency. Follow the new upload-recovery.json result for registered-file readability after restart; all nine registered files from the verified upload run were readable with matching bytes/checksums after restarting the API. Permanent file loss was not demonstrated.

Evidence: new upload-concurrency.json, upload-concurrency-verified-run.log, download-concurrency.json and the capped containers' state/log. Finance/payment correctness was not assessed.

**Additional enhancements and verification requirements**

1. **Backup automation and file consistency.** The large snapshot restored matching counts for 100,018 bookings, 50 users, 40,822 notifications, 40,823 outbox records, 84,054 readiness records and one document. The archive was 1,061,941,565 bytes; dump took about 90 seconds and restore/verification about 63 seconds locally. The smaller restore also passed sign-in and an exact private-document download. Matching encryption keys worked; a wrong key failed safely. Add/verify scheduled encrypted off-host backups, matching secret backups, object-version consistency, retention and isolated restore exercises. A procedure in the repository does not verify an external backup schedule, and these local timings are not a production recovery guarantee. The restarted audit also restored 100,018 synthetic bookings into a separate PostgreSQL server for the resource-isolated endurance run; its fresh fixture excluded old mail to exercise new backlog generation.
2. **Operational visibility.** The earlier Windows working-set concern was not reproduced in the capped Linux worker during the new run; see the measured resource summary above. No worker OOM/leak is claimed. Queue age, throughput, deadline lateness, mail age and actionable stale/recovery states still need stronger visibility and alerts. Some job names fall back to technical identifiers, status refresh is manual, and external alert delivery was not verified.
3. **Structural document validation.** A clean scanner verdict allowed the deliberately incomplete synthetic PDF bytes to be stored. MIME signature and malware checks do not establish that a PDF/image can actually be opened. Consider bounded structural validation and an appropriate damaged-file message. This finding does not claim that the app can verify a document's real-world authenticity.
4. **Repeated local times at the autumn DST change.** The converter chose `2026-10-29T21:30Z` for Cairo 23:30, where that local clock reading has two possible occurrences. The intended product policy was not established. Explicitly choose/show an offset/occurrence or reject ambiguous slots; test deadlines against the chosen instant.
5. **Build-context hygiene.** `.dockerignore` does not exclude `artifacts/`; that folder measured about 852MiB before the large archive. Other patterns exclude some contents, so 852MiB is not an exact copied-context figure. Exclude audit backups, fixtures and reports from release images. An older inspected image had E2E files but no `artifacts` directory; no existing leaked real credential was established. Keep only needed release diagnostics.
6. **Complete the browser and real-infrastructure matrix.** The original Firefox cache failed to launch with `spawn UNKNOWN`; a fresh audit-only installation subsequently launched Firefox 155 and completed the selected matrix. Physical iOS/Android devices, Safari on Apple hardware, real screen readers, real cloud bucket IAM/version permissions, real ClamAV signatures/freshness, production TLS/proxy distribution, external inbox delivery/bounces and alert delivery were not certified. Local scanner/S3 protocol tests are useful evidence for integration logic, not those external guarantees. The user chose local testing, so no external staging was used.
7. **Resource-isolated endurance.** The earlier interrupted run remains a failed verification attempt. The new run uses a separate PostgreSQL container, capped API/worker containers and separate synthetic delivery/storage fixtures. Its final status and precise workload are reported above. A passing two-hour profile does not establish unlimited capacity or replace backup, failover and real deployment verification.

**Working behavior observed**

- Four-role and company/assignment access checks, including denied foreign-company/unassigned access and denied Partner use of Admin actions.
- Cross-process booking invalidation, rollback isolation, prepared-download survival across restart, shared limits/leases, safe retry after an interrupted mutation, and no last-seat overbooking in the exercised probes.
- Durable requirements retries, controlled operational completion/cancellation cases, auth/MFA/recovery/invitation cases covered by the executed integration records.
- Scanner infection verdict: **422 FILE_REJECTED** with a clear message and zero stored documents. Scanner unavailable: **503 SCANNER_UNAVAILABLE** with retry guidance and zero stored documents. Clean verdict: **201**. An earlier commentary inference about generic scanner errors was corrected; the completed evidence shows those cases work.
- S3 exact-key version deletion removed the three expected versions/markers and retained the similarly named unrelated key. Permission denial was rejected.
- Actual SMTP transport retained encrypted mail and scheduled a retry after a controlled 421 rejection, then accepted exactly one test message on recovery and cleared the stored payload.
- Reset query tokens, reset path tokens and referrer contents were redacted in the Caddy probe.
- Both restore exercises, protected-data tampering/wrong-purpose checks, and the earlier healthy portion of ordinary worker-enabled traffic.


**Recommended repair order**

First repair concurrent document memory limits, search capacity, affected dependencies, completion isolation, lost job ownership, deadline scheduling, security-mail priority and missing health coverage. Then correct storage deadlines/messages, DST handling, warning wording, search privacy, login hydration, contrast, RTL tabs and malformed-input responses. Repair stale-submit messaging, test selection/fixtures and the cancellation runbook. Keep the verified document-concurrency and post-restart file checks in the release gate. Follow with the separately identified operational and external verification work.

**Cleanup and source preservation**

Cleanup result: **complete**. Removed 2 remaining owned containers, the private file volume and the private network; the three named disposable schemas were checked/dropped. Temporary E2E specs were archived under browser-sources and removed from the default E2E directory. Disposable runtime environment files, the fixture dump and the audit-only Firefox installation were removed. Source comparison checked 1224 baseline files and found 0 changes. Original project containers were left running. Full guarded cleanup evidence: [cleanup.json](D:/project/artifacts/all-priorities-reaudit-2026-10-27/cleanup.json).

The original dirty working tree was preserved. The audit changed only its reports/drivers/temporary fixtures; no application fixes, dependency updates, deployment or customer communication were performed. Reproduction drivers require local owned schemas and synthetic fixture providers. Private runtime environment files and disposable data are removed after final evidence capture.
