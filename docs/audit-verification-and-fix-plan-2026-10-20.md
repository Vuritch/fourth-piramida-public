# Audit verification and implementation plan — 20 October 2026

This document explains the supplied Full-Platform Audit in plain language, checks its claims against the current source, and defines the implementation and release work needed to close them. Application code, application data, migrations and deployment settings were not changed during this review. This document is the only file added.

Implementation update, 21 October: **Package A is complete as a qualified release baseline and
Package B is ready to start.** See [the closure evidence](release-evidence-2026-10-21-package-a-closure.md)
for final handoff source `175f968`, executed GitHub checks, image identities and the remaining exact
statement-test exception and advisory browser failures. The review findings below describe the
original 20 October source; later packages are not claimed as implemented by this update.

## 1. The decision in plain language

The audit is substantially useful, but several statements are too absolute or miss controls that already exist. The platform needs targeted improvements and release verification. The findings do not justify a rewrite.

The most consequential work is to close gaps around email outcomes, payout destination changes, public voucher lookup, truthful public pricing, and reproducible releases. Other findings concern public discovery, accessibility, localization and operating limits. Those have different urgency depending on whether the next milestone is an internal pilot, a public launch or multiple API instances.

There is no evidence in this review that money has been lost, an attacker has exploited a vulnerability, or every historical record flagged by an old audit is corrupt. A possible failure path is a reason to fix a control; it is not evidence that an incident occurred.

## 2. What I actually verified

Reviewed working tree: branch `Omar`, commit `75844c32d04b22b0018b4eec69aa50bce51c5290`, with the same modified files and untracked `apps/web/components/team/` described by the audit. Findings describe this working tree, not just committed HEAD.

Fresh checks performed:

| Check | Result | What this establishes |
| --- | --- | --- |
| `pnpm audit --json` | Zero reported advisories; 605 total dependencies in the report | The old advisory list is stale for this lockfile at review time. This does not prove absence of application vulnerabilities. |
| `pnpm audit --prod --json` | Zero reported advisories; 284 direct/transitive production dependencies in that report category | Confirms the supplied production advisory result; optional dependency counts are reported separately. |
| Six focused API unit files | 36 passed, zero failed | Existing voucher token, access policy, rate-limit, PDF-ticket, email-template and mail-security behavior has focused coverage. |
| Public headline price unit file | 20 passed, zero failed | Existing API headline calculations and price-basis classifications cover group, vehicle, flat, mixed and mandatory-extra examples. |
| `node scripts/check-source-packaging.mjs --tracked` | Passed; 1,190 source/configuration files inspected | No silently ignored source paths under that script's rules. It does not ensure every current untracked Team component is committed. |
| Runtime versions | Node `24.18.0`, pnpm `12.7.0` | **Additional release prerequisite:** Node is below the project's required `>=24.21.0 <25`. `.nvmrc`, CI and Docker target `24.21.0`. |

The first focused test command was:

```powershell
node scripts/test-api.mjs --unit src/modules/catalog/voucher-verification.test.ts src/memory-rate-limit.unit.test.ts src/modules/documents/document-download-store.test.ts src/modules/notifications/email-template.test.ts src/modules/notifications/mail-security.test.ts src/modules/access/access-policy.test.ts
```

The second was:

```powershell
node scripts/test-api.mjs --unit src/modules/catalog/public-headline-price.test.ts
```

The unit runner points the database at an intentionally unreachable test address. One mail shutdown test logs a caught background connection error and still passes; that output is not an SMTP or database integration pass. The voucher response test simulates the projection rather than exercising the actual HTTP endpoint. Real route tests are required in the remediation work.

Not performed: a full release run, a production or historical database query, real SMTP sends, bank/provider operations, a browser/contrast audit, Lighthouse/load measurements, migration or backup rehearsals. The reported previous 14 API and nine Team browser scenarios were inspected as coverage evidence, not rerun here. The Node mismatch must be corrected before the project release gate can run in this shell.

## 3. Corrections to the supplied audit

1. **Voucher possession tokens already exist.** [voucher-token.ts](D:/project/apps/api/src/modules/documents/voucher-token.ts:13) generates an HMAC token; [document-pdf.service.ts](D:/project/apps/api/src/modules/documents/document-pdf.service.ts:85) puts it into the QR URL. [public-catalog.routes.ts](D:/project/apps/api/src/modules/catalog/public-catalog.routes.ts:438) checks it. Missing proof prevents disclosure of full names, hotel, room, pickup instructions, passenger manifest and agency phone. The real issue is that reference-only lookup still returns booking existence, tour, date/time, guest counts, masked names and agency identity.
2. **Staff verification email is already queued.** The call from staff management invokes Better Auth inline, but [auth.ts](D:/project/apps/api/src/auth.ts:87) calls [localized-email.ts](D:/project/apps/api/src/modules/localization/localized-email.ts:97), which creates an outbox row. The remaining problems are enqueue/configuration failure, misleading `verificationEmailSent` naming, no clear Team resend action, and the Team UI ignoring that returned flag. `sendOnSignIn: true` also provides an existing recovery mechanism when its callback succeeds. Permanent lockout is not established.
3. **Old payout revisions are intentionally retained on existing requests.** [wallet-implementation-evidence.md](D:/project/docs/wallet-implementation-evidence.md:15) documents this policy, and `preview()` explicitly permits an existing payout's retained revision. That avoids silently redirecting a payment after bank details change. It does not resolve the stale-preview-to-new-request gap or provide an explicit post-change release acknowledgment. Fix the lifecycle, while keeping the original payment evidence.
4. **Hero video already respects reduced motion and connection preferences.** [hero-video.tsx](D:/project/apps/web/components/hero-video.tsx:100) checks reduced motion, save-data and slow connections, and pauses when hidden or outside the viewport. Responsive media delivery still needs work and measurement. A measured Core Web Vitals failure has not been established.
5. **Public extras already expose included/required status.** `isIncluded`, `isRequired`, selection mode and individual price-row units are in the payload. Selectability, eligibility, quantity limits and `extraPricingUnit` are omitted. Do not rebuild fields that already exist.
6. **The pricing label problem is broader than the audit describes.** The dedicated catalog cards use `fromPrice.basis`, but landing/related cards and both detail implementations still contain hardcoded per-person labels. Fix all these surfaces together. This review confirmed presentation defects; it did not establish that the booking engine charges the wrong amount.
7. **PDF memory limits reject new preparations; they do not evict valid tickets.** The store preserves unexpired downloads when full. Restart loss and routing between replicas remain real limitations.
8. **Wallet serialization is a correctness control, not a demonstrated defect.** Measure contention before changing it. The code allows four total transaction attempts: the initial attempt and up to three retries.
9. **Release CI already exists.** [verify.yml](D:/project/.github/workflows/verify.yml:1) invokes the release gate; [release.yml](D:/project/.github/workflows/release.yml:1) builds and preserves an image with SHA/checksum evidence. Extend and run these workflows rather than propose a new pipeline from scratch. No fresh successful run was established here.
10. **SEO fixes improve discovery; they do not guarantee Google indexing or rich results.** A missing robots file does not itself make public pages unindexable. The confirmed problem is weak links and metadata. `TouristTrip` is a valid Schema.org type, but that alone does not establish eligibility for a dedicated Google rich result.

## 4. Every finding, explained and classified

“Confirmed” below means the relevant failure path or limitation is visible in source. It does not mean the failure has happened in production.

| ID | Is it a real problem? | Simple explanation | What changes after fixing it |
| --- | --- | --- | --- |
| SEC-1 | **Confirmed defect; the proposed guarantee needs qualification.** | An email can be accepted by SMTP and then lose its audit/status update. The worker can later send it again. | Every attempt has durable evidence; known successes have atomic status/audit updates; uncertain sends receive reconciliation instead of blind retry. Plain SMTP still cannot promise exactly one inbox delivery. |
| FIN-1 | **Confirmed stale-request gap plus a documented policy needing stronger controls.** | A preview can become stale before a new payout is created. Existing payouts intentionally keep old bank details, but edits/archive do not force a fresh release decision. | New requests require a current active destination. A changed destination blocks further release until reviewed; processing money stays under reconciliation with its reservation intact. |
| SEC-2 | **Confirmed metadata enumeration; token absence claim is wrong.** | Guessing sequential references reveals booking and partner activity even though full passenger details require an existing token. | Missing/invalid proof reveals no booking metadata; valid existing QR vouchers continue to work; probing receives dedicated limits. |
| ACC-1 | **Confirmed inconsistency and Team recovery/feedback gap.** | Updates accept newly past staff expiry dates. Team can report creation success even when verification was not queued. | Expiry edits are consistent; administrators see setup/mail state and can resend safely. Existing queue/retry infrastructure is reused. |
| REL-1 | **Confirmed release-evidence gap; historical counts unverified.** | Some required source is untracked, the known-issues record is stale, and the exact release and deployment have not been certified. Local Node is also below the required version. | The tested image matches the deployed image; migration, recovery and historical exceptions have dated evidence and owners. |
| PUB-1 | **Confirmed design limit; inventory loss depends on catalog size.** | The browser can search only the first 100 trips it received. Raising the cap postpones the problem. | Every eligible published trip can be found; totals and filters describe the full inventory; URLs preserve search state. |
| PUB-2 | **Confirmed discovery/metadata gaps; wording is overstated.** | Most main trip cards open JavaScript modals instead of linking to full pages. Sitemap/canonical/social metadata are missing. Direct detail pages already exist. | People and crawlers get real links and complete public URLs; shared links have useful previews. Ranking and indexing remain external outcomes. |
| PUB-3 | **Confirmed commercial presentation defect.** | A price of $150 for a whole group can be shown as $150 per person. `UNIT` is also relabeled as adult in detail breakdowns. | Cards, modals, full detail pages and extras describe the actual charge unit. A four-person group is no longer led to interpret a $150 group price as $600. |
| PUB-4 | **Confirmed defect.** | The landing page throws away API errors and says new trips are coming soon when the catalog is unavailable. The dedicated catalog already has an error contract. | Visitors see an honest temporary error, retry and, if available, carefully labeled cached data. |
| PUB-5 | **Confirmed projection/offer gap; some flags already exist.** | Active extras are exposed even when partners cannot select them, and quantity/age/pricing rules are missing from the public view. | Optional selectable extras show accurate rules. Required/included services remain truthful; the site does not advertise unavailable choices. |
| A11Y-1 | **Confirmed labels/semantics problems; contrast is unverified.** | City/sort controls lack purpose labels; duration has an unassociated label; category buttons claim to be tabs without full tab behavior; image clicks are pointer-only. | Filters work predictably with keyboard and screen readers; contrast/zoom are measured rather than assumed. |
| LOC-1 | **Confirmed public URL/content gap.** | A language cookie changes a page, but a shared URL does not reliably specify its language. Location, option and image-alt fields can remain untranslated. | Arabic/German/Polish pages have stable language URLs and correct alternate links, with translated business content where published. |
| LOC-2 | **Confirmed email localization defect.** | Localized booking emails still receive English detail labels, English traveler plurals and en-US-formatted dates. | Each recipient receives translated detail cards and correctly formatted dates, numbers and direction. |
| PERF-1 | **Confirmed missing responsive image delivery; speed impact unmeasured.** | Plain remote images lack a shared optimization pipeline. Hero video has several safeguards already. | Appropriate image sizes/formats reduce unnecessary transfer; field/lab measurements establish the actual benefit. |
| SCALE-1 | **Confirmed process-local limit and inaccurate documentation.** | Each API process keeps its own request counters. Restart clears them and adding instances multiplies the effective allowance. Authenticated general quotas are keyed per user, not just per IP. | A single-process pilot has an explicit constraint, or shared limits behave consistently across instances. |
| SCALE-2 | **Confirmed restart/replica limitation.** | Prepared PDFs live in one process for three minutes with bounded capacity. A different process or restart cannot retrieve them. | Private shared storage and a bounded worker keep downloads working across restarts/instances; users see useful retry/progress states. |
| SCALE-3 | **Intentional control; throughput risk is unmeasured.** | One partner's financial changes run in order under strong isolation, which can slow bursts. | Contention, latency and retries are visible and tested; only proven bottlenecks are optimized while preserving financial rules. |
| UX-1 | **Confirmed funnel defect.** | Login carries the selected tour; registration does not carry it through onboarding and approval. | Eligible partners return to the selected tour after setup instead of searching again. |
| MAINT-1 | **Confirmed maintenance concern, not an immediate user failure.** | Team is 3,215 lines and public-site is 1,999 lines. The extra wallet notification module has no imports/callers found in source. | Smaller feature boundaries and one notification path make future changes easier to review. No new user-facing feature is implied. |

## 5. Implementation order and work packages

Start release preparation immediately. Finish each work package with its own acceptance evidence, then run the whole gate on the final milestone artifact. Do not treat an early passing gate as certification for later edits.

### Work package A — Freeze the evidence and prepare a reproducible release (REL-1)

1. Inventory the current changes and all files imported from `components/team/`. Include those files in the intended source commit after review; preserve other in-progress user work.
2. Use the already-pinned Node `24.21.0` runtime for local release checks, matching CI and Docker. Do not weaken the engine requirement to match the older shell.
3. Extend source-packaging checks to catch required untracked imports or validate a fresh checkout build. The existing packaging check passes despite the untracked Team directory.
4. Isolate integration fixtures. Reproduce the known settings-toggle/readiness failures and recorded shared-schema failures. Correct behavior or fixture setup based on the actual contract; preserve assertions until their meaning is resolved.
5. Update `docs/known-issues.md`: separate confirmed-open, fixed-with-evidence, historical-review and environment-verification items. Replace the old advisory list with the dated fresh result.
6. Run the existing release workflow against an exact clean commit, preserve results on success and failure, and record commit SHA, lockfile hash, runtime, migration set, image digest and configuration version.
7. Extend the existing CI/image workflow with retained diagnostic artifacts, targeted wallet/access/browser jobs if absent, and the relevant new checks below. Inspect actual coverage: a root test/build command is not proof that every custom browser fixture script ran.

**Pass criteria:** fresh checkout includes all Team imports, the supported runtime is used, meaningful regressions are resolved or explicitly release-gated, and the final commit/image can be reproduced. This package prepares release evidence; production rehearsal is package J.

### Work package B — Close payout destination lifecycle gaps (FIN-1)

Primary files: [wallet-payout.ts](D:/project/apps/api/src/modules/wallet/wallet-payout.ts:10), wallet routes/query/UI, Prisma schema and a new forward migration if review fields are added.

Recommended policy: existing payouts retain their original destination snapshot for evidence. Editing/archiving must never silently substitute another account. A changed destination requires a new explicit decision before a payment can start.

1. Separate “verified historical revision” validation from “eligible current destination” validation. New preview, new request, and acceptance of new destination terms require active, non-revoked, current, verified, same-partner, currency-compatible details.
2. Fix the concrete race: preview → destination edited/archived → `request()`. Revalidate current/active status inside the same partner financial transaction as reservation and creation. Reject stale terms without creating a payout or hold.
3. For unpaid existing payouts, record a destination-review hold and increment the payout version when bank details are edited/archived. Store the change reason/version and show it on Partner/Admin screens. Avoid overloading the existing processing-reconciliation state for a payout with no payment attempt.
4. Block APPROVE/START while the hold remains. Recommended normal path: choose the latest verified active destination, use the existing revised-terms and partner-consent flow, and approve again. If retaining an obsolete revision is a required business exception, implement an explicit permissioned acknowledgment bound to that exact revision and destination-change version, with a reason and partner confirmation. Never allow an exception for a safety-revoked destination.
5. For PROCESSING payouts, move the existing attempt into unknown/reconciliation after a safety-relevant destination change. Keep funds reserved until verified bank evidence resolves the outcome. A paid payout's history remains immutable.
6. Keep destination mutation, affected payout flags/versions and audit events atomic under the existing per-partner lock. Make sure all transitions, cancellation, rejection and verified failure handle holds consistently.
7. Backfill a review report for existing unpaid/processing payouts referencing inactive or superseded destinations. Flag/review them; do not manufacture bank outcomes or release funds automatically.

**Tests:** edit/archive between preview/request; edit/archive before approval/start; concurrent edit/start; retained-revision exception if implemented; revoked destination; changed currency; stale expected version; repeated request ID; processing payment with an unknown bank result; cancellation releasing an unpaid hold exactly once. Run both Wallet and Finance-funded cases and assert balances, reservations and audit events.

**User-visible result:** a changed bank account produces a visible stop-and-review step. Older evidence stays intact. Approve/Start still manages an offline payment workflow; these actions do not themselves transfer money through a bank integration.

### Work package C — Make mail outcome handling auditable (SEC-1)

Primary files: [mail.ts](D:/project/apps/api/src/mail.ts:256), notification delivery routes/UI, mail schema/migration and worker orchestration.

1. Add a durable delivery-attempt record or equivalent fields: attempt identity, owner/fencing token, stage, lease, started/finished timestamps, sanitized outcome and provider acknowledgment/message identifier when available. Record intent before calling an external sender. Enforce uniqueness for the one final success record per logical mail.
2. Distinguish preparation from external submission. An expired preparation lease can be safely reclaimed; an expired attempt that may have submitted to SMTP becomes `UNKNOWN`/reconciliation unless the provider supports a safe idempotent replay.
3. Renew ownership while preparing/rendering/sending, set a bounded end-to-end deadline, and check ownership before submission and finalization. SMTP currently has 10-second connection/greeting and 15-second socket timeouts, which reduce ordinary slow-send risk but do not remove crash ambiguity. Worker jobs already have a database job lock, while admin-triggered delivery uses another path; all entry points need the same row-level ownership contract.
4. After a known SMTP acceptance, write SENT state and the redacted EMAIL_SENT audit in one database transaction, guarded by the ownership token. Require exactly one owned state transition before incrementing `sent`. Check every conditional update count; a stale worker cannot report an owned success.
5. If finalization fails after acceptance, retry database finalization where safe, then reconcile the durable attempt. Do not run the normal “sending failed → PENDING” path merely because an audit/database update failed after SMTP success.
6. Keep the current stable Message-ID, but do not mistake it for provider-enforced idempotency. Add a stable provider idempotency key/webhook handling only where the selected provider supports it. Provider “accepted,” “delivered,” “bounced” and “complained” are different outcomes.
7. Expose unknown outcomes, audited manual resend, queue age, attempts, failures and audit-finalization problems. Keep security tokens/bodies redacted. Review existing stale SENDING rows conservatively during rollout.

**Tests:** audit insert failure; status-update failure after accepted send; process termination immediately before/after submission; expired lease; lost ownership; long preparation; timeout with unknown SMTP outcome; two independent workers and admin-triggered work; duplicate webhook; security-token expiration; shutdown; manual resend audit. Use a fake transport or test SMTP provider, never real customer recipients.

**User-visible result:** support can distinguish queued, accepted, failed and uncertain mail. Internal duplicate retries and misleading success counts are reduced. A transaction around audit/status alone cannot eliminate the SMTP/database crash window. Exactly-once delivery must not be a release promise.

### Work package D — Restrict public voucher lookup (SEC-2; coordinate SCALE-1)

Primary files: [public-catalog.routes.ts](D:/project/apps/api/src/modules/catalog/public-catalog.routes.ts:368), voucher token module, voucher verification page and security limit service.

1. Reuse the existing signed QR token. Validate possession before projecting any booking data. For missing/invalid proof and unknown references, return the same generic unavailable contract; omit existence, status, partner, date, counts and masked traveler fields.
2. Preserve valid issued QR links. If token rotation/revocation is added, version the scheme and define old-voucher compatibility explicitly; do not casually rotate the shared auth secret.
3. Add a dedicated limiter before expensive booking work: per-IP plus a hashed reference/lookup dimension, with bounded storage, sensible TTL, 429/Retry-After behavior and trusted proxy checks. Use the shared limiter design in package H, or the existing durable security limiter if its contract fits after inspection. A per-reference budget must not let an attacker lock out a legitimate voucher indefinitely.
4. Preserve `no-store`; add noindex to voucher pages and strict token/referrer/log handling. Log sanitized request outcomes without putting QR tokens or guest data into logs.
5. Update manual verification UI to request scanning/pasting the full voucher link. If reference-only support lookup is necessary, keep it behind authenticated authorized access.

**Tests:** the actual HTTP route with missing, malformed, wrong-booking, tampered and valid tokens; unknown and existing references have the same no-proof body shape; no confidential fields appear without proof; existing PDFs scan successfully; rate limits across replicas when enabled. Crypto-helper and simulated projection tests are insufficient alone.

**User-visible result:** scanning a genuine voucher continues to work. Entering a guessed booking reference does not reveal travel or partner information. Human-readable booking numbers can stay sequential; changing them is not necessary to close the information leak. Benchmark the counter only if booking allocation becomes a measured bottleneck.

### Work package E — Repair staff expiry and recovery feedback (ACC-1)

Primary files: [access.routes.ts](D:/project/apps/api/src/modules/access/access.routes.ts:72), staff management service, Team components and auth/outbox integration.

1. Validate expiry in the service as well as request parsing. Reject a newly assigned past expiry consistently on create/update. Explicitly support viewing/editing an already-expired staff record without accidentally reactivating it; an unchanged expired date needs a defined contract. Reuse suspension for immediate disablement unless an explicit expire-now feature is actually required.
2. Rename or version `verificationEmailSent` into an honest delivery-request state such as queued/unavailable/failed-to-queue. Keep compatibility during a coordinated API/UI change. Queue success is not SMTP success.
3. Show verification/setup state and a Team “Resend verification” action scoped to the account's tenant and owner permissions. Reuse Better Auth token generation and the existing mail outbox. Apply cooldowns, audit and duplicate-request handling. Never mark an email verified simply to get past a failure.
4. Display the returned failure/status in Team. Keep the created account visible with an actionable setup warning. Reuse the existing failed-mail operations view where suitable; avoid a second independent queue.

**Tests:** newly past expiry rejected; unchanged expired record remains expired; expiry extension preserves suspension; staff email change revokes sessions and resets verification; failed enqueue then resend; SMTP failure after successful queueing; cross-tenant resend denied; repeated resend/cooldown; supported sign-in-triggered verification still works.

**User-visible result:** the administrator knows whether onboarding needs attention and has a safe recovery button. These are reliability fixes to a substantially implemented Team feature, not a missing roles system.

### Work package F — Make the public offer correct (PUB-3, PUB-4, PUB-5)

Ship the pricing label fix early, before directing more traffic to inaccurate descriptions.

1. Add one shared typed formatter for headline basis, detailed charge unit and extra pricing unit. Preserve distinct PERSON/ADULT/CHILD/INFANT, GROUP, VEHICLE, BOOKING, UNIT, FLAT and SAMPLE_PARTY meanings where applicable. Never map UNIT to ADULT. Mixed pricing should explain its sample party/quantity assumptions instead of implying a universal per-person rate.
2. Use the formatter in the dedicated catalog, landing cards, related cards, both detail implementations, breakdowns and extras. Keep the existing tested headline calculation and booking quote engine authoritative. Add currency-aware display and retain “from” where the price is illustrative.
3. Extend public choice types/projections with `partnerSelectable`, age eligibility, min/max quantity and `extraPricingUnit`; preserve `isIncluded`, `isRequired`, selection mode and existing row units. Show optional saleable choices only. Keep mandatory/included services represented truthfully as inclusions or required fees, even if they are not a user-selectable add-on.
4. Evaluate mandatory headline calculations against choices the partner can actually use. Simply filtering the outgoing option list while leaving a cheaper unusable mandatory choice in headline calculations can create another misleading price. If an offer cannot be priced honestly, use a clear unavailable/quote-required state rather than inventing a price.
5. Avoid promising date availability until a date-aware availability check exists. Localize option labels through package I. Until full rules can be honored, hide optional selection controls while keeping truthful included/mandatory descriptions.
6. Pass `{ trips, error }` to the landing page, as the dedicated catalog already can. Render three separate states: successful inventory, a genuine empty catalog, and unavailable inventory. Include retry/contact; if last-known-good data is used, bound its age and label it, without presenting stale prices as a guaranteed quote. Escape internal diagnostics from user-facing error text.

**Tests:** fixtures for each price basis and mixed mandatory charges across all public surfaces; a $150 group trip never says per person; UNIT stays a unit; included/required flags remain; non-selectable optional extras disappear; age/quantity rules agree with the booking engine; 500/timeout/malformed data produces error UI; successful empty data produces a genuine empty state. Retain and extend the 20 passing headline tests.

**User-visible result:** the offer describes what partners can actually buy, in the correct units. Catalog failures no longer look like an empty business. These changes correct presentation and contracts; they do not silently rewrite existing quotes or confirmed booking prices.

### Work package G — Make every public trip findable and accessible (PUB-1, PUB-2, A11Y-1)

Primary files: catalog route, public catalog/landing/detail components, public-catalog fetch/types, app metadata and new sitemap/robots conventions. Read the installed Next 16.3.8 guides before implementation.

1. Define a validated catalog query contract: locale, search, category, city, duration, price range, sort and bounded page size. Recommend numbered server pages for the current numbered UI, with stable sort tie-breakers and an accurate total/filtered total. Cursor pagination is an alternative only if the user experience changes accordingly.
2. Apply visibility and all filters before count/pagination. Return facets for the complete relevant inventory, not just the current page. Implement locale-aware search and deterministic sorting. Handle missing prices consistently.
3. For price filters/sorting, use the authoritative headline basis/amount. Compare within a defined display currency or an explicit conversion policy; do not sort raw EUR/USD/EGP amounts together. If computed price sorting needs a published read model, invalidate it on publication, price, option and FX changes. Never paginate first and sort the page afterward.
4. Put filter/page state in the URL. Reset page on filter changes, preserve back/forward behavior and cancel obsolete requests. Server-render the initial page. Landing can request a small featured set plus the true total; it need not fetch every trip.
5. Provide a separate paged stream of all public published codes/last-modified values for sitemap generation. It must not inherit the 100/200 UI limit, expose private products or convert an API failure into an empty sitemap. Cache/retain a valid sitemap when appropriate and monitor regeneration failure.
6. Render actual `<Link>`/anchor URLs on cover, title and view-details actions. Keep optional quick view as an enhancement. New-tab, copy-link, keyboard navigation, direct links and JavaScript-disabled navigation must work.
7. Choose the stable canonical public entry path, considering that `/` currently rewrites anonymously to `/explore` while authenticated root is a workspace. Add metadataBase, page-specific canonical, Open Graph/Twitter and truthful, safely serialized JSON-LD. Do not make personalized workspace output a public canonical page.
8. Add sitemap and robots using the installed framework conventions. Public pages remain crawlable. Auth, account, voucher and internal layouts/routes receive explicit noindex where appropriate. Authentication remains the protection for private data. Do not block crawling of a public login URL while expecting the crawler to read its noindex tag.
9. Label city/sort controls and connect duration label to the visible Radix trigger's id. Convert category filters to ordinary buttons with `aria-pressed`, which fits filtering, instead of incomplete tabs. Make covers real links, provide focus visibility and announce result changes without interrupting typing. Check modal focus and focus return.
10. Run axe including contrast and manual keyboard/screen-reader checks in light/dark and RTL. Verify 320/360/390/414px, 200% zoom, long translations and error states. Small text is a review target, not automatically a contrast violation.

**Tests:** at least 250 eligible trips, private/unpublished exclusions, search finding trip 201+, stable page boundaries for an unchanged dataset, true totals/facets, invalid filters, missing prices, currency behavior, URL back/forward, link navigation with JavaScript disabled, sitemap covers every eligible trip, metadata/JSON-LD safety, generic service failures, accessible names/keyboard/contrast.

**User-visible result:** all public inventory can be found; totals are truthful; links are shareable; keyboard users can operate filters. Search engines can discover and understand pages more reliably. Google ranking, rich-result display and conversion increases must be measured after launch, not promised by implementation.

### Work package H — Remove operational scale boundaries deliberately (SCALE-1, SCALE-2, SCALE-3)

**Rate limiting:** for an initial single-API pilot, correct the durable/IP-only documentation, pin one API process with an operational guard, document restart reset behavior and monitor rejects. This is a temporary deployment decision, not a distributed fix. Before a second process or replica, implement an atomic shared limiter using existing infrastructure where practical. PostgreSQL can serve low-volume security budgets; Redis/edge limiting is suitable for high-rate general traffic if operated properly. Define per-actor/per-IP keys, trusted proxy handling, TTL/cardinality bounds, and backend-outage behavior. Sensitive verification/auth routes must not silently become unlimited during an outage. Test independent instances and restarts.

**PDF reliability:** first return clear bounded-capacity/retry errors and recoverable expired-ticket UI. Then add a durable generation job with document id/version/locale/actor/tenant binding, reuse the existing private storage boundary, and keep Chromium concurrency/queue limits. Store output privately with a short lifetime and cleanup. Prefer authorized API downloads backed by shared storage to preserve permission rechecks. If signed URLs are chosen, document their bearer access, lifetime and revocation trade-off; do not make generated financial documents public. Ensure old booking versions, current permissions and changed assignments are rechecked as required.

**Wallet capacity:** preserve advisory locks, Serializable isolation and financial invariants. Instrument lock wait, transaction duration, retries, timeout rate and per-partner tail latency. Establish a business workload target, benchmark one busy partner and many partners, and inspect database connection ceilings. Move network/rendering/storage work outside money transactions where safe. Consider queues/finer locks only if measurements prove a bottleneck and invariant tests and financial review support the design.

**Tests:** two-instance shared limits including backend failure; PDF preparation on A then download on B; API and worker restart; expired/revoked access; full queue and storage failure; stale document version; cleanup; realistic same-partner financial bursts plus failure/retry injection. Assert ledger/hold totals as well as latency.

**User-visible result:** predictable abuse limits and document downloads, with measured financial throughput. Scaling infrastructure is introduced only when its operational requirements are understood; the wallet's safety controls remain intact.

### Work package I — Finish language and onboarding continuity (LOC-1, LOC-2, UX-1)

1. Give public locale variants explicit URLs, for example `/en/explore/trips/CODE` and `/ar/explore/trips/CODE`. Add public locale routing without unnecessarily moving existing internal workspace routes. Pass locale explicitly to server catalog/localization fetches; a cookie may remember preference but must not override an explicit language URL. Separate cache keys by locale.
2. Add locale-preserving internal links, an equivalent-page language switch, self-canonical per published language, reciprocal hreflang and an x-default policy. Add sitemap alternates only for genuinely published supported translations. Redirect legacy public URLs consistently after the URL policy is chosen. Cookie localization remains valid for the internal app.
3. Extend the existing translation authoring/import/export/publishing system for option group/choice labels, appropriate destination text/entities and meaningful image-alt translations. Product/category translations already exist; reuse them. Add forward schema changes only for content that lacks a translation representation. Do not automatically translate user-entered bank/guest/company identifiers.
4. Run an actual completeness report on the relevant saved Arabic/German/Polish catalogs. Complete and linguistically review missing content; publish only supported complete variants. Document the language-tag subset; broader BCP-47 extension support is optional unless a real customer requirement needs it.
5. Change booking email details into translatable structured inputs, not already-formatted English strings. Translate labels, pluralize guests and format dates/numbers per recipient before rendering HTML/text. A date-only service date must remain the same calendar day; actual timestamps use the booking's correct time zone. Use existing configured language direction rather than detecting Arabic alone.
6. Add a validated booking-intent record for registration. Carry the selected tour through registration, verification, complete-profile and delayed partner approval, using a bounded-lived server record or appropriately protected state. Support cross-device email links if required; a sessionStorage-only solution cannot do that. Allow only same-origin permitted destinations and recheck account access, tour publication, availability and current prices on return. Consume/expire intent after use. Login links from registration must carry the same intent.

**Tests:** explicit locale overrides a conflicting cookie; reciprocal alternates only for published content; locale caches do not cross-contaminate; RTL/long text; all supported email locales; Cairo midnight/DST and date-only cases; registration with delayed approval, another device, deleted/private tour and rejected external redirect.

**User-visible result:** shared Arabic/German/Polish links open in the intended language, operational emails are readable end to end, and approved new partners can resume their selected trip. If multilingual acquisition is part of the initial marketing launch, this package belongs before that launch, not automatically in a later phase.

### Work package J — Rehearse migration, data review and operations (REL-1)

Start this alongside code work; finish it again against the actual final release image.

| Area | Required work and evidence | Expected result |
| --- | --- | --- |
| Old schema and 19 recorded differences | Restore the relevant populated database into a separate protected staging environment; compare applied migration metadata, checksums and actual schema; classify every mismatch. Use reviewed forward migrations or documented history recovery only after determining what actually happened. | Known migration behavior for the intended target; no resets or casual editing of applied migration files. |
| Seven recorded cancelled/capacity cases | Rerun read-only diagnostics on the relevant historical schema; identify each booking, approval/exception history, capacity record and required business correction. | Confirmed cases are corrected through a reviewed, repeatable business repair with before/after evidence; counts are current. |
| 378 readiness review candidates | Recompute and classify per rule, missing evidence, stale status or intended policy. These are candidates, not 378 proven corrupt records. | Real exceptions have owners; no fabricated traveler/document evidence. |
| Backup and restore | Back up database, private files and required encryption/signing keys; restore to a separate host; start the exact image; record checksums, recovery point and measured restoration time. | The team knows what can be recovered and how long it takes. |
| SMTP and deliverability | Use test recipients for reset/verification/invitation/booking cases, failures, bounces and provider feedback; verify domain authentication in the actual target. | Real provider behavior is demonstrated; queue success is not confused with inbox delivery. |
| Private storage and scanner | Verify private access, encryption/runtime permissions, uploads/downloads, clean/infected files, scanner unavailable and storage unavailable; never use real malicious files outside an approved scanner test procedure. | Private documents remain private and existing fail-closed controls work in deployment. |
| Providers and jobs | Smoke-test only the enabled provider integrations; verify job ownership, retry/timeout, health and alert routing. Bank payouts currently operate offline; do not invent an online-bank integration requirement. | Operators can observe and resolve failed jobs/providers. |
| Accessibility/browser/mobile | Enable contrast; perform screen-reader, keyboard, zoom and narrow viewport passes; reproduce the old header overflow and recorded browser failures. | Actual regressions are fixed; old unconfirmed reports are closed only with fresh evidence. |
| Load | Test realistic catalog traffic, PDF queueing, wallet bursts, database pool ceilings and restart behavior. | Deployment capacity and failure behavior are measured. |
| Financial UAT | Independently review Wallet and Finance-funded payouts, old/new destinations, consent, uncertain payments, partial outcomes, returns and overpayments with evidence. | Operators can reconcile real exceptions without double-paying or inventing credit. |

Keep historical/data repair separate from normal code migrations. No automated repair should rewrite immutable ledger history; use existing compensating operations when money changes are required. Review the actual repair set before running it on live records.

### Work package K — Reduce maintenance risk after behavior is stable (MAINT-1)

Extract price formatting, public cards/detail sections and API result types during the packages that need them. Then split Team into account, invitation and role features around the already-created `components/team/` files. Choose one wallet notification service after checking recipients, permissions, preference behavior, transaction boundaries and localization. Remove the unused implementation only after static/runtime wiring is confirmed. Existing notifications in `wallet-core.ts` must not be sent twice during consolidation.

Use focused boundary/regression tests for meaningful behavior; avoid adding tests that merely mirror file layout. Re-run Team/access/browser coverage after extracting it. This work improves change safety but should not delay the immediate payout/mail/public-price fixes.

### Work package L — Measure and improve public media delivery (PERF-1)

1. Record a repeatable baseline for landing, catalog and full detail pages on a throttled mobile profile: image/video bytes, LCP, CLS, INP or an appropriate interaction proxy, and script cost. Distinguish lab scores from real-user field measurements. CSS already reserves aspect-ratio space for some covers; missing HTML dimensions alone does not prove observed layout shift.
2. Use the existing media/storage boundary or an approved image CDN for controlled responsive variants. If using Next Image, configure narrow allowed remote patterns, responsive `sizes`, intrinsic dimensions or a correctly sized fill container, and appropriate caching. Do not enable a wildcard arbitrary-host optimizer that creates an unrestricted server-side fetch surface.
3. Prioritize the actual above-the-fold hero/LCP image or poster; lazy-load below-the-fold media. Generate suitable modern formats and mobile crops without upscaling small originals. Keep useful alt text and broken-image fallback behavior.
4. Preserve the hero's implemented motion/save-data/visibility controls. Verify network requests to confirm unused clips do not download prematurely, and limit preload to the active or genuinely needed next clip. Keep a readable poster-only experience when video is disabled or fails.
5. Re-measure the same page/data/device profiles and set budgets based on the established baseline and launch targets. Investigate client animation cost only where the trace shows a bottleneck. Add regression budgets to the existing CI where the environment is repeatable.

**Tests and evidence:** optimized source selection at mobile/desktop sizes; allowed/blocked image hosts; stable image boxes; reduced-motion/save-data video request behavior; image/video failure; before/after transfer and performance traces. Do not close this finding with the presence of a Next Image import alone.

**User-visible result:** less unnecessary media transfer and a faster measured mobile experience, while retaining the current visual design and accessibility preferences.

## 6. Delivery milestones and practical outcomes

| Milestone | Required packages/results | What becomes possible |
| --- | --- | --- |
| Reproducible baseline | A; supported Node; tracked Team source; agreed test isolation | Reliable work can proceed against a known artifact. This is not production certification. |
| Controlled finance pilot | B, C, D, E; package H single-process decision or shared limiter; relevant J provider/data/migration/recovery/financial checks; full gate on the pilot image | Known partners can use the platform with documented operational oversight and explicit exception handling. |
| Public marketing launch | F and G; secure voucher behavior; public error/accessibility checks; L baseline and improvements required by the measured launch targets; relevant I work for advertised languages; full gate on the launch image | Full inventory is findable, public rates are accurately described, links work and outages are handled honestly. |
| Multiple API instances | H shared limits/shared PDF storage plus two-instance session/job/download testing and load evidence | A second instance does not silently weaken limits or break prepared downloads. |
| Broader quality rollout | Remaining I and L work, and K | Better localized communication, onboarding continuity and lower maintenance risk. |
| Finance without routine manual supervision | All finance-critical controls, independent UAT, real provider/recovery evidence, agreed monitoring and exception ownership | A justified operational decision can be made. Fixing source alone does not supply bank automation or remove offline payment duties. |

A finding is closed only when its changed behavior, acceptance tests and any required operational evidence pass on the same release artifact. No defensible calendar estimate follows from this source inspection alone: provider access, historical migration repair and language review are material scheduling dependencies.

## 7. Preserve the parts already working

Keep the implemented roles/invitations/access scoping, current API price calculations, tenant checks, idempotency/version controls, immutable financial history, security headers and log redaction. The 56 focused passing checks support selected parts of this baseline; they are not a complete authorization, financial or accessibility certification.

Do not reopen already-resolved dependency advisories without new evidence. Do not rebuild existing voucher cryptography, mail queueing, video preference handling or release CI just because the audit omitted them. Optional features such as dual approval, a search engine, fancy price calculators, richer dashboards, role templates and canary deployment can be scheduled after the concrete defects and milestone requirements are covered.

## 8. Technical references behind the qualifications

- Google recommends real anchors with href values for reliable link discovery: [Google link best practices](https://developers.google.com/search/docs/crawling-indexing/links-crawlable).
- Robots exclusion and noindex are different controls; a crawler must fetch a page to see its noindex instruction: [Google noindex guidance](https://developers.google.com/search/docs/crawling-indexing/block-indexing).
- Rich results require a supported feature and its requirements; Schema.org vocabulary alone is not a guarantee: [Google supported structured data](https://developers.google.com/search/docs/appearance/structured-data/search-gallery), [Schema.org TouristTrip](https://schema.org/TouristTrip).
- SMTP explicitly has timeout situations that can result in duplicate copies: [RFC 5321](https://datatracker.ietf.org/doc/html/rfc5321/). Application audit/status transactions cannot make SMTP and PostgreSQL a single atomic delivery operation.
- Implementation conventions were checked against the installed Next documentation for [sitemaps](D:/project/apps/web/node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/01-metadata/sitemap.md), [robots](D:/project/apps/web/node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/01-metadata/robots.md), [internationalized routing](D:/project/apps/web/node_modules/next/dist/docs/01-app/02-guides/internationalization.md), [images](D:/project/apps/web/node_modules/next/dist/docs/01-app/01-getting-started/12-images.md) and [safe JSON-LD serialization](D:/project/apps/web/node_modules/next/dist/docs/01-app/02-guides/json-ld.md).
