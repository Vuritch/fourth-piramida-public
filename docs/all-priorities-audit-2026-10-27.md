**Superseded by the [final audit after Docker recovery](D:/project/docs/all-priorities-final-audit-2026-10-27.md).** The fresh two-hour API profile completed successfully. Separate search and document stress checks exposed further failures, and audit cleanup is complete. This initial interrupted-run report is retained as historical evidence.

**Nonfinancial audit of priorities 1–7 — 27 October 2026**

**Outcome.** The application has useful working protections, but it is not ready for an “everything passed” conclusion. This audit recorded 19 finding groups covering product behavior, operational hardening, dependencies, documentation, and test reliability. The distinctions below matter: an observed HTTP failure is stronger evidence than an unverified production risk, and a package advisory is not proof of an exploitable application path.

The user chose local isolated testing. Finance/payment correctness was excluded. The unmodified production worker scheduler was exercised against synthetic records; its finance jobs were not assessed. No production deployment, real customer email, or application fix was performed. Application source matched the previous 1,224-file verification snapshot. Audit drivers, reports, and temporary test fixtures were added separately.

| Priority | Work completed | Result and remaining boundary |
| --- | --- | --- |
| 1. Workers and deadlines | Production scheduler, concurrent processes, lock-connection loss, malformed frozen policy, a due-warning queue probe, ordinary dates and DST | Failures and scheduling limitations reproduced. |
| 2. Burst performance | About 100,000 bookings; 100-client burst alongside 20 steady clients, live streams, worker recovery and separate browser checks | Broad search and detail requests failed under this combined workload. |
| 3. Deployment/storage/scanning/email | Actual S3 SDK against a controlled endpoint, version deletion, scanner verdicts through the API, real SMTP rejection/retry, actual Caddy log configuration | Several controls passed; storage deadlines and deployment verification remain incomplete. No real cloud IAM or external inbox certification. |
| 4. Backup and restore | Small isolated restore with sign-in/private download; large consistent-snapshot restore including 100,018 bookings and object bytes; matching/wrong-key checks | Restore checks passed. Automated off-host recovery and a resource-isolated rehearsal remain to be verified. |
| 5. Long operation and monitoring | Worker-enabled sustained workload, resource/queue observations, injected failed-job health check | Planned two-hour run was interrupted after about 38 minutes by local Docker/PostgreSQL unavailability. It did not pass a multi-hour gate. |
| 6. Security/recovery | Auth/MFA/invite tests, role/scope probes, encryption, proxy privacy, malformed compression, current production dependency audit | Working access protections plus dependency, search-privacy, mail-queue and error-handling findings. |
| 7. Browsers/mobile/accessibility | Chromium and WebKit recovery/localization checks; Chromium four-role visibility at 320/1280px; contrast and early-input probes | Product issues and test-fixture limitations found. Firefox could not launch locally; real devices and screen readers remain unverified. |

**Evidence and interpretation**

- API and web production builds passed. Selected unit checks passed **34 test records**. Integration execution passed **83 records**, including nested records; these are not 83 separate user journeys. One requested passenger-privacy test path was incorrect and was not executed; F18 explains why the targeted integration runner still returned success.
- Separate-process checks passed **13 of 14 cases**. The remaining case preserved one submission, one hold and one lifecycle event but returned one confusing 404; see F16. Four additional role/recovery cases passed.
- The maintained recovery/localization selections, adapted to avoid invalid teardown, produced **28 passed checks** in Chromium/WebKit. Two accessibility failures were real contrast findings; six other failures involved obsolete selectors or colliding fixtures. A later targeted run completed **eight Chromium role/layout checks and two observation probes** before the WebKit phase hit database unavailability. These are overlapping runs, not one fully green browser suite.
- The final healthy sustained checkpoint recorded **49,331 requests over 2,100 seconds (35 minutes), zero HTTP errors and zero detected scope violations**. The run used two API processes, 20 active HTTP clients chosen from a 50-account fixture covering all four roles, 20 live streams, the production worker, and about 100,000 bookings. Unread-message volume was not the previous 20,000-message profile.
- After local infrastructure failed, a later checkpoint recorded **51,387 requests and 1,329 faults**. They must not be presented as a successful endurance result or assigned wholly to an application defect. Docker Engine calls failed/hung and PostgreSQL connections were terminated/refused. The cause was not established. The overlapping restore shared the PostgreSQL service, and the original large-dump checksum driver buffered the archive; test-harness resource pressure cannot be excluded. The driver now hashes the archive as a stream.
- The earlier 15-minute successful run remains evidence for its earlier workload, which had workers disabled. This audit exercised different conditions.

Detailed evidence lives in [the audit artifact folder](D:/project/artifacts/all-priorities-audit-2026-10-26).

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

**F03 — Due warnings wait behind bulk recovery work. High under recovery load; reproduced.**

Readiness work is ordered by `nextAttemptAt`, with at most 500 evaluations per default run. A large older queue can remain ahead of a newly due operational deadline. A booking was initially evaluated, scheduled for its 12-hour warning boundary, and then monitored across that boundary. It remained pending with zero deadline-warning events more than six minutes after the deadline.

Example: after a restart/backfill, thousands of future bookings need routine evaluation. A booking's warning becomes due now, but the worker keeps processing older routine work first. Admin and Partner receive the warning late.

Use operational urgency/deadlines as part of scheduling, reserve processing capacity for due boundaries, and expose overdue work age. Preserve durable recovery rather than discarding older work.

Evidence: `deadline-queue-probe.json`; [readiness batching](D:/project/apps/api/src/modules/bookings/booking-readiness-processing.ts:120).

**F04 — The readiness worker can wait on a company lock before reaching SKIP LOCKED. Medium scalability limitation; reproduced.**

Readiness first acquires a company-wide advisory lock and only then asks for the booking row with `SKIP LOCKED`. Holding that company lock for 700ms kept the readiness call waiting; one probe took about 1,167ms. The SQL row-lock instruction works, but it does not bypass this earlier lock.

Example: someone edits one booking while the worker evaluates another booking for the same Partner. The worker can wait even though the second booking row is free.

Consider a nonblocking ownership attempt for background work, followed by a durable reschedule. Keep the established lock order and business consistency; blindly moving/removing the lock would create other risks.

Evidence: `READINESS_SKIP_LOCKED_WAIT`; [lock before row claim](D:/project/apps/api/src/modules/bookings/booking-readiness-processing.ts:79).

**F05 — Combined burst load causes server errors and slow screens. High; measured.**

The 100-client burst ran alongside 20 steady clients, workers, live streams and separate browser activity. At about 100,000 bookings:

| Request | Burst requests | Result | p95 |
| --- | ---: | --- | ---: |
| Broad booking search | 100 | 43 HTTP 200; **57 HTTP 500** | 9,382ms |
| Booking detail | 100 | 93 HTTP 200; **2 HTTP 500; 5 HTTP 503** | 7,832ms |
| Booking list | 104 | All HTTP 200 | 4,267ms |
| Summary | 104 | All HTTP 200 | 3,258ms |
| Approval queue | 22 | All HTTP 200 | 9,059ms |

Logs include connection-pool timeouts. Broad search constructs expensive matches across many fields before returning a small result page. These figures describe this compound local workload, not 100 users in isolation or production capacity.

Example: several staff search guest names while workers recover a backlog. Some searches fail with a generic error, and other booking screens take several seconds.

Profile query plans, improve broad-search indexing/query construction, bound expensive concurrent work, and budget connections across API/auth/worker processes. Return a clear retryable response for recognized temporary capacity failures. Increasing every pool without a database budget is not a sufficient fix.

Evidence: `load-100000.json`, `burst-run.log`, `load-100000-a.log`/`b.log`; [search construction](D:/project/apps/api/src/modules/search/search.service.ts:34), [pool defaults](D:/project/packages/database/src/client.ts:16).

**F06 — Private-storage reads and purge operations lack explicit application deadlines. Medium hardening gap; source and stall probe.**

Uploads have a 60-second abort signal. Get, remove, version listing and version deletion do not have the same explicit bounds. A controlled stalled read remained pending until the harness forced the connection closed. The short probe establishes pending work and missing application cancellation; it does not establish a production outage duration.

Example: private storage stops answering while a Partner downloads a document or the worker purges retained versions. The operation can occupy resources beyond the application's intended request/shutdown window.

Apply bounded connection/body/operation deadlines, cancel work on request abort/shutdown, and preserve cleanup retry state. Keep useful 503/retry guidance and existing private access controls.

Evidence: `storage-probes.json`; [S3 operations](D:/project/apps/api/src/modules/bookings/booking-document-storage.ts:80).

**F07 — Worker health can pass while two important jobs are failed. High monitoring defect; reproduced.**

The worker health check's required-job list omits `booking_document_cleanup` and `booking_operational_notifications`. Both were marked failed with 99 consecutive failures in the isolated probe, while other required jobs were current. The health command exited 0 and reported `ok: true`.

Example: document deletion and booking warnings stop working, but the container health check remains healthy.

Include both jobs, test their freshness and failure state, and ensure the monitor distinguishes disabled jobs from missing/stopped jobs.

Evidence: `HEALTH_OMITS_TWO_CRITICAL_JOBS`; [health job list](D:/project/apps/api/src/scripts/check-operations.ts:17).

**F08 — Operational mail can delay password resets behind a large queue. High recovery/security-availability risk; queue behavior observed, expiry not observed.**

The shared outbox is ordered by due time/id, not security priority. The default worker drains up to 20 messages every 15 seconds, approximately 80/minute when delivery is fast and no other delivery trigger contributes. During recovery, observed pending mail grew from 21,405 to over 40,000 while delivery continued.

A real reset request for a synthetic Partner account returned 200 and queued a security message behind **25,195 pending messages**. It remained pending with zero attempts during subsequent observations. Its outbox expiry was 50 minutes after creation. Database unavailability interrupted the observation before an expiry or delivery outcome could be established. At the observed drain rate, that backlog substantially exceeds the message's available lifetime.

Example: a Partner forgets their password during a large recovery run. Ordinary booking notices consume the available delivery capacity, so the reset email can arrive too late or expire in the queue.

Give security mail reserved/priority capacity, maintain provider-safe throughput, and alert on age versus expiry. Expired tokens must continue to be rejected; simply sending expired links is not a fix.

Evidence: `security-queue-probe.json`, `operations-observations.json`; [outbox order](D:/project/apps/api/src/mail.ts:274), [scheduler interval](D:/project/apps/api/src/operational-jobs.ts:63).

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

**F12 — Typing before login hydration can erase the email address. Medium UX defect; reproduced in Chromium.**

With application JavaScript delayed, the visible email input accepted text before React attached its handlers. After hydration and a password edit, the email became blank. The independent probe needed no database. A separate WebKit delayed-script probe could not reach a visible input and is not claimed as a reproduction.

Example: on a slow connection a user quickly enters their email and password. The form later says the email is missing because the initial text was lost.

Preserve pre-hydration/autofilled values, or keep editable controls unavailable until they can retain input reliably. Add an early-input regression test rather than relying only on fast page loads.

Evidence: `login-hydration-probes.json`, `early-login-chromium.png`; [controlled form state](D:/project/apps/web/components/login-form.tsx:30).

**F13 — Small navigation labels have insufficient contrast. Medium accessibility defect; detected in Chromium and WebKit.**

Axe flagged shared navigation section labels at approximately **3.46:1**, below the reported **4.5:1** requirement for that small text. Observed examples include Command Center and Commercial & Catalog. The issue was detected from the Admin System Health screen in both engines; wider role coverage still needs completion.

Example: a user with reduced contrast sensitivity has difficulty reading the 10px section labels even though the links are present.

Darken the light-theme text/increase effective contrast and review small-text readability in both themes and narrow layouts. Keep keyboard/focus checks alongside automated scans.

Evidence: `browser-focused-results.json` and `contrast-evidence.json`; [shared shell](D:/project/apps/web/components/app-shell.tsx).

**F14 — Malformed compressed JSON is reported as an unexpected server failure. Medium validation defect; reproduced.**

Two gzip trailing-data probes against the actual application middleware returned HTTP 500 with an internal-error response. Logs identified `Z_DATA_ERROR`. The six limited compression probes did not terminate the server; no crash exploit was demonstrated.

Example: a malformed compressed request reaches a public/unmatched path. The client receives “An unexpected error occurred” instead of a clear invalid-body/unsupported-encoding response, and monitoring records a server failure.

Map known decoding/input errors to a controlled 400/415 response without exposing driver details. Separately update the affected body-parser dependency in F19.

Evidence: `parser-probes.json`, `parser-gzip-0.log`; [JSON middleware](D:/project/apps/api/src/app.ts:220), [error handler](D:/project/apps/api/src/app.ts:132).

**F15 — One duplicate submission response incorrectly says the booking was not found. Low UX issue; observed once.**

Twelve concurrent submit requests produced one success, ten 409 conflicts and one 404 “The booking was not found.” The booking, reservation and lifecycle event were each created only once. The data protection worked; the unsuccessful request's explanation was confusing. A repeat probe remains pending after infrastructure recovery.

Example: two tabs submit the same draft. One succeeds; the other can suggest the booking disappeared rather than explaining that its state changed.

Return an appropriate already-submitted/stale-state response when an authorized booking has transitioned, while retaining 404 behavior for genuinely absent/inaccessible bookings.

Evidence: `multiprocess-results.json`, MP13.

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

Example: someone asks to run a privacy test using a misspelled path. Other selected tests pass, and the command appears successful although the privacy file never ran. This happened to the initial passenger-privacy selection in this audit; it is explicitly excluded from the claimed coverage.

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

**Additional enhancements and verification requirements**

1. **Backup automation and file consistency.** The large snapshot restored matching counts for 100,018 bookings, 50 users, 40,822 notifications, 40,823 outbox records, 84,054 readiness records and one document. The archive was 1,061,941,565 bytes; dump took about 90 seconds and restore/verification about 63 seconds locally. The smaller restore also passed sign-in and an exact private-document download. Matching encryption keys worked; a wrong key failed safely. Add/verify scheduled encrypted off-host backups, matching secret backups, object-version consistency, retention and isolated restore exercises. A procedure in the repository does not verify an external backup schedule, and these local timings are not a production recovery guarantee.
2. **Worker budgets and operational visibility.** Late local worker samples were roughly 585–596MiB versus the production Compose worker's 512MiB setting. Windows process working set does not prove Linux-container OOM, and no leak was established. Test the actual container limit, monitor queue age/throughput/memory, and show clear stale/overdue states and recovery actions in System Health. Some job names currently fall back to technical identifiers, and status refresh is manual. External alert delivery was not verified.
3. **Structural document validation.** A clean scanner verdict allowed the deliberately incomplete synthetic PDF bytes to be stored. MIME signature and malware checks do not establish that a PDF/image can actually be opened. Consider bounded structural validation and an appropriate damaged-file message. This finding does not claim that the app can verify a document's real-world authenticity.
4. **Repeated local times at the autumn DST change.** The converter chose `2026-10-29T21:30Z` for Cairo 23:30, where that local clock reading has two possible occurrences. The intended product policy was not established. Explicitly choose/show an offset/occurrence or reject ambiguous slots; test deadlines against the chosen instant.
5. **Build-context hygiene.** `.dockerignore` does not exclude `artifacts/`; that folder measured about 852MiB before the large archive. Other patterns exclude some contents, so 852MiB is not an exact copied-context figure. Exclude audit backups, fixtures and reports from release images. An older inspected image had E2E files but no `artifacts` directory; no existing leaked real credential was established. Keep only needed release diagnostics.
6. **Complete the browser and real-infrastructure matrix.** Firefox installed but failed to launch with `spawn UNKNOWN`. Physical iOS/Android devices, Safari on Apple hardware, real screen readers, real cloud bucket IAM/version permissions, real ClamAV signatures/freshness, production TLS/proxy distribution, external inbox delivery/bounces and alert delivery were not certified. Local scanner/S3 protocol tests are useful evidence for integration logic, not those external guarantees. The user chose local testing, so no external staging was used.
7. **Repeat endurance and recovery with resource isolation.** Use a dedicated PostgreSQL service/volume and a restored dataset, keep restore stress separate from the steady-state gate, then run at least the planned multi-hour workload with the production resource limits. The interrupted run cannot establish a leak-free or stable multi-hour production result.

**Working behavior observed**

- Four-role and company/assignment access checks, including denied foreign-company/unassigned access and denied Partner use of Admin actions.
- Cross-process booking invalidation, rollback isolation, prepared-download survival across restart, shared limits/leases, safe retry after an interrupted mutation, and no last-seat overbooking in the exercised probes.
- Durable requirements retries, controlled operational completion/cancellation cases, auth/MFA/recovery/invitation cases covered by the executed integration records.
- Scanner infection verdict: **422 FILE_REJECTED** with a clear message and zero stored documents. Scanner unavailable: **503 SCANNER_UNAVAILABLE** with retry guidance and zero stored documents. Clean verdict: **201**. An earlier commentary inference about generic scanner errors was corrected; the completed evidence shows those cases work.
- S3 exact-key version deletion removed the three expected versions/markers and retained the similarly named unrelated key. Permission denial was rejected.
- Actual SMTP transport retained encrypted mail and scheduled a retry after a controlled 421 rejection, then accepted exactly one test message on recovery and cleared the stored payload.
- Reset query tokens, reset path tokens and referrer contents were redacted in the Caddy probe.
- Both restore exercises, protected-data tampering/wrong-purpose checks, and the earlier healthy portion of ordinary worker-enabled traffic.

**Recommended order**

First address dependency updates, completion isolation, lost job ownership, due-deadline scheduling, security-mail priority, heavy-search admission/query work and the missing health checks. Then correct DST handling, misleading messages, sensitive-search persistence/logging, login input preservation, contrast and malformed-input responses. Repair test selection/fixtures and policy documentation before claiming complete release coverage. Follow with the bounded storage/worker/container and external verification work above.

**Cleanup and reproducibility**

All audit load processes were stopped. Temporary browser specs were preserved under `browser-sources/` in the artifact folder and removed from the default E2E directory. The large local dump files were removed after recording their checksums/results. No application source fix or production deployment occurred.

Database cleanup could not complete: PostgreSQL at local port 5433 refused connections and Docker Engine calls timed out/returned errors. The owned synthetic schemas and restore databases therefore remain pending cleanup; their names and guarded removal are in [cleanup-audit.mjs](D:/project/artifacts/all-priorities-audit-2026-10-26/cleanup-audit.mjs). It checks local targets and ownership markers before dropping only this audit's databases/schemas. It does not reset the application database. Cleanup must be rerun after the local service is available. See `cleanup.json` and `docker-availability.json`.

For reproduction, use the pinned project runtime with the audit drivers, owned `fp_test_*` schemas, private fixture directories and local-only delivery/storage endpoints. Do not run the fixture/worker drivers against application data. The evidence includes deliberate faults and failed probes; preserve their expected outcomes instead of interpreting every command's exit code as an application regression.
