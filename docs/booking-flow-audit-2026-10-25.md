# Admin and Partner booking / cancellation audit

Audited 25 October 2026, Africa/Cairo. This is an audit of the current working tree, including its existing uncommitted changes. No booking implementation fixes were made as part of this audit.

Remediation completed 26 October 2026: all 16 findings below are fixed. See the [detailed fixes and verification report](booking-flow-fixes-2026-10-25.md). The findings below preserve the original audit evidence and describe the behavior before those fixes.

## Result

**The booking lifecycle has strong transaction and history protections, but it is not ready for a “no issues” sign-off. There are 16 actionable product findings: eight high-priority and eight medium-priority.** The most serious problems are misleading cancellation amounts, cancellation requests without complete concurrency protection, and booking search failures.

The backend correctly calculated and posted a cancellation-fee revision of **100.00 USD** while the current UI, given the same 200.00 USD cancelled entitlement and 50.00 USD original policy fee, displayed **25.00 USD** for a 50% revision. This is a material review/approval problem even though the backend arithmetic is correct.

Read-only checks of the current application database were reassuring:

| Diagnostic | Records inspected | Flagged findings |
| --- | ---: | ---: |
| Booking lifecycle, confirmation evidence, capacity links and pending amendments | 63 bookings | 0 |
| Frozen requirements, missing-item lists and persisted readiness | 25 active/non-cancelled confirmed bookings | 0 |

Both checks ran inside enforced read-only transactions. These results describe the current configured application database; they do not close findings previously recorded against other historical databases.

The audit exercised the real API/business services against isolated PostgreSQL, actual React components in Chromium, and signed-in Admin/Partner journeys against a fresh production build. Some older test suites have outdated fixtures or expectations. Those failures are retained and explained below, rather than counted as product bugs automatically.

## Evidence and interpretation

Evidence directory: [booking-flow-audit-2026-10-25](D:/project/artifacts/booking-flow-audit-2026-10-25).

- [Machine-readable verification summary](D:/project/artifacts/booking-flow-audit-2026-10-25/verification-summary.json).
- [Backend edge-case observations](D:/project/artifacts/booking-flow-audit-2026-10-25/api-observations.json).
- [Cancellation UI observations](D:/project/artifacts/booking-flow-audit-2026-10-25/ui-observations.json).
- [Source hashes](D:/project/artifacts/booking-flow-audit-2026-10-25/source-hashes.json), covering 143 relevant source/test files.
- [Read-only application lifecycle report](D:/project/artifacts/booking-flow-audit-2026-10-25/application-lifecycle-integrity.json).
- [Read-only application readiness report](D:/project/artifacts/booking-flow-audit-2026-10-25/application-readiness-integrity.log).

“Passed” below means the exercised assertions passed. A passing **BUG reproduction** means the defect was successfully demonstrated; it does not mean the implementation is fixed. Counts include suite-parent records where the Node test runner reports them, and repeated verification runs must not be added together as unique scenarios.

## How the statuses fit together

Booking approval, cancellation, operational completion, readiness and financial settlement are separate dimensions. A booking can be operationally completed and still have missing requirements or an unsettled balance. A partial cancellation is a recorded decision affecting selected guests; it should not be inferred solely from a nonzero monetary amount.

| State / situation | Admin behavior checked | Partner behavior checked | Audit result |
| --- | --- | --- | --- |
| New booking / draft | Choose Partner, tour, date, guests, options and currency; quote before saving | Company-scoped tour selection, mobile booking and live quote | Updated signed-in creation checks pass for both roles |
| Draft saved during document upload | Draft/version protections and attachment ownership | Upload can save the working draft; existing drafts remain resumable | Backend checks pass; older browser fixtures need updates |
| `SUBMITTED` | Review, request changes, reject or confirm | Correct initial request before departure, or withdraw | Core lifecycle and Partner editing checks pass |
| `UNDER_REVIEW` | Review current version | Versioned correction resubmits for review | Concurrent/stale decision protections pass |
| `RESUBMITTED` | Must review current request/version | Same official reference retained | Core regression checks pass |
| `CHANGES_REQUESTED` | Clear reason and affected sections; previous hold released | Review instructions, edit and resubmit | Current backend flow passes; older tests still use retired section names |
| `REJECTED` / `WITHDRAWN` initial request | Closed initial approval action, history retained | No confirmed-tour cancellation fee for initial withdrawal | Core withdrawal/hold-release checks pass |
| `CONFIRMED` | Frozen commercial/timing/requirements snapshot; permitted corrections and amendments | Changes require approval | Core rules pass; searching this status fails, F01 |
| Confirmed with pending amendment | Review exact proposal and authoritative impact | Revise or withdraw proposal; accepted booking remains intact | Extensive transaction/race checks pass |
| Pending cancellation | Decide exact request; unrelated mutations locked | Pending request and withdrawal; no immediate late-request seat release | Locks pass; withdrawal identity/version gaps remain, F06–F07 |
| Approved partial cancellation | Release only cancelled guest capacity; retain accepted history and extra-service allocation | Remaining guests continue; restoration may be requested before departure | Core allocation passes; free guests lose list indicators, F08 |
| Approved full cancellation | Ordinary detail edits closed; owner can revise fee or use audited restoration | Read-only details; request restoration before departure | Core backend and live journey pass; fee review UI has F03–F05 |
| `COMPLETED` | Operational completion and finance kept separate | Read-only ordinary booking details | Frozen-end checks pass |
| Completed with missing hotel / room | Completion still happens; amber missing-item warning remains | Missing items remain visible | Readiness/completion matrix passes |
| Missing required, unwaived documents at departure | Automatic cancellation before completion, frozen policy charge and released seats | Warnings and predeparture upload window | Current enabled workflow passes; legacy applicability is preserved |
| Restoration request pending | Owner reviews selection and fresh impact | No seats/booking changes until approval; may withdraw before departure | Live UI journey and API checks pass |
| Restoration request rejected / withdrawn / expired | No guest restoration; owner may start a separate authorized correction | Expiry enforced at departure, including delayed workers | Backend deadline/concurrency checks pass |
| Owner restores guests before tour end | Reacquire seats/funding and reverse applicable cancellation fees | Sees accepted result after approval | Core checks pass |
| Owner restores after tour end | Target Completed; explicitly waive missing documents where required | Cannot submit a late restoration request | Backend and actual-dialog checks pass |
| Owner corrects Completed → Cancelled | Reviewed fee and compensating financial entries | No owner-only controls | Dedicated status-correction checks pass |

## Confirmed issues

Priority **P1** means address before relying on the affected booking/cancellation path. **P2** is a real correctness, clarity, validation or recovery issue that should be fixed in the same remediation effort.

| ID | Priority | Finding | Affected scope |
| --- | --- | --- | --- |
| F01 | P1 | Search fails in the Confirmed filter | Admin and Partner |
| F02 | P1 | Assigned-staff search can make a visible booking unreachable | Reproduced for Partner staff; shared mechanism also serves assigned staff |
| F03 | P1 | Approved-fee revision preview uses policy fee as cancelled entitlement | Admin owner; Partner receives the resulting financial outcome |
| F04 | P1 | Pending-cancellation fee controls show the wrong value and guest counts | Admin cancellation review |
| F05 | P1 | USD age fees are displayed without conversion to settlement currency | Admin cancellation / fee revision |
| F06 | P1 | Stale withdrawal can withdraw a replacement cancellation request | Admin and Partner cancellation withdrawal |
| F07 | P1 | Partner cancellation API accepts no reviewed booking version | Partner cancellation API |
| F08 | P2 | Free-guest cancellation loses the partial-cancellation/list-restoration indicator | Admin/Partner lists and capabilities |
| F09 | P2 | Completed booking with an earlier partial cancellation is labelled fully cancelled | Cancellation workspace, both roles |
| F10 | P2 | Successful cancellation save plus failed reload is reported as a failed operation | Cancellation and approved-fee actions |
| F11 | P1 | A valid 101-guest booking cannot use the default full-cancellation selection | Admin and Partner |
| F12 | P2 | “Net partner refund” promises a refund without checking funding/collections | Cancellation review copy |
| F13 | P2 | Server validation is generic and lacks field errors | Booking and cancellation APIs |
| F14 | P2 | Booking history overflows a narrow mobile viewport | Booking details/history |
| F15 | P2 | Cancellation modal can close while its mutation is pending | Admin/Partner cancellation modal wiring |
| F16 | P2 | Invalid fee text is displayed as a valid amount and Save stays enabled | Admin cancellation fee controls |

### F01 — Confirmed search throws instead of returning bookings

**Reproduction:** create a confirmed booking, search its exact official reference under All, then repeat under Confirmed. All succeeds; Confirmed throws `Unsupported booking search relation`. The result reproduced for both Admin and Partner service scopes.

**Cause:** the Confirmed filter uses `amendments: { none: { status: "PENDING" } }`. The ranked-search predicate compiler handles many-relations through `.some` only and rejects `.none`.

**Fix:** support the actual relation predicates used by the status filters, including `none`, or use one shared, fully scoped SQL/query representation. Preserve matching count, ranking and cursor behavior. Test every status both with and without search, not only the All tab.

Sources: [booking-ranked-search.ts:34](D:/project/apps/api/src/modules/bookings/booking-ranked-search.ts:34), [booking-list-filter.ts:29](D:/project/apps/api/src/modules/bookings/booking-list-filter.ts:29). Evidence: `confirmed-search` in the backend observations and the broad integration failure in `meeting-remediation-regressions.integration.test.ts`.

### F02 — Assigned staff can get an empty search with one visible result and no next page

**Reproduction:** make 30 matching bookings unassigned to a staff member and a later-ranked matching booking assigned to them. With page size 25, their broad search returns **total = 1, rows = 0, next cursor = null**. Searching the exact reference finds their assigned booking.

**Cause:** ranked candidate IDs are limited before Prisma's request-level assignment predicate is applied. Invisible candidates occupy the ranked page, then the scoped fetch removes them. The scoped count still correctly reports one match.

No cross-company disclosure was demonstrated. The confirmed defect is that authorized staff cannot discover their own booking through a normal matching search.

**Fix:** apply tenant and staff-assignment visibility before ranking and `LIMIT`. Use the same visibility in count, cursor validation and result selection. Add fixtures where invisible matches outnumber an entire page.

Sources: [booking-lifecycle.service.ts:94](D:/project/apps/api/src/modules/bookings/booking-lifecycle.service.ts:94), [access-context.ts:12](D:/project/apps/api/src/access-context.ts:12). Evidence: `assigned-staff-search` in the backend observations.

### F03 — Fee-revision display can materially disagree with the saved charge

**Reproduction:** accepted cancelled entitlement **200.00 USD**, policy fee **50.00 USD**, choose a **50%** revision. The UI treats 50.00 as the total cancelled value and shows **25.00 USD**. The real revision service saves and posts **100.00 USD**. The backend integration verified the final case amount and net ledger entries.

This is not a rounding difference: it is the wrong calculation basis. The same source of data also makes Full and some fixed/custom previews unreliable. After partial restoration, the correct basis must be the remaining cancelled entitlement, not an unadjusted historical total.

**Fix:** obtain a backend-reviewed fee impact for the selected case, including remaining cancelled entitlement, remaining affected guest counts, frozen conversion and consumed-service minimum. Display those exact amounts and bind the final action to the reviewed version/impact.

Source: [booking-cancellation-workspace.tsx:432](D:/project/apps/web/components/booking-cancellation-workspace.tsx:432). Evidence: [fee-entitlement.png](D:/project/artifacts/booking-flow-audit-2026-10-25/fee-entitlement.png), `fee-revision-posting` in the backend observations.

### F04 — Pending cancellation has conflicting financial review panels

**Reproduction:** a pending partial request cancels one of three guests with a cancelled entitlement of 200.00 USD. Its request summary shows the correct 200.00 USD, but the fee controls' live preview shows **0.00 USD cancelled value**, a **0.00 USD fee**, and **three guests**. A fixed 10.00-per-person decision should use the one affected guest and calculate 10.00.

**Cause:** the selected case defaults to an approved case. When there is only a pending case, no selected case is available and the fee controls fall back to zero. Their counts come from the current full-party selection rather than the pending request. With earlier approved cases, the controls can instead pick the wrong historical case.

**Fix:** use the exact pending request as the review context. Keep the summary, fee controls, affected guests and final decision tied to the same case/version. Disable approval until the authoritative fee impact is valid.

Sources: [booking-cancellation-workspace.tsx:187](D:/project/apps/web/components/booking-cancellation-workspace.tsx:187), [booking-cancellation-workspace.tsx:449](D:/project/apps/web/components/booking-cancellation-workspace.tsx:449). Evidence: [pending-guest-counts.png](D:/project/artifacts/booking-flow-audit-2026-10-25/pending-guest-counts.png).

### F05 — Age-fee preview ignores frozen FX

**Reproduction:** accepted conversion is 2 settlement units per USD, settlement currency EUR, and Adult fee is **10.00 USD**. The UI displays **10.00 EUR**. The backend calculates **20.00 EUR**. The test exchange rate is deliberately simple to make the discrepancy unambiguous; the bug applies to any non-1 rate.

**Cause:** the frontend sums USD age fees and prints the sum with the settlement currency label. It has no conversion input in `calculateLiveFee`.

**Fix:** display the backend's result using the accepted/frozen conversion. Label USD inputs and settlement output separately. Do not fetch a fresh market rate to reinterpret an accepted booking. Check both normal cancellation decisions and revisions, after any partial restoration.

Source: [cancellation-fee-controls.tsx:71](D:/project/apps/web/components/cancellation-fee-controls.tsx:71). Evidence: [age-fee-fx.png](D:/project/artifacts/booking-flow-audit-2026-10-25/age-fee-fx.png) and the backend financial oracle.

### F06 — Withdrawal is not bound to the request the user reviewed

**Reproduction:** create pending cancellation A, withdraw A, create replacement B for a different selected guest, then submit the old screen's withdrawal. The current service withdraws B. Its transaction serializes correctly, but it selects the latest pending request instead of checking A's identity.

**Fix:** require the reviewed case ID and its expected version/state; check the booking version as appropriate. Reject an old action against A once A is closed. The UI must send the case being shown. A booking version alone is insufficient where request replacement does not advance that version.

Sources: [booking-exception-workflow.service.ts:189](D:/project/apps/api/src/modules/bookings/booking-exception-workflow.service.ts:189), [booking-draft.routes.ts:810](D:/project/apps/api/src/modules/bookings/booking-draft.routes.ts:810). Evidence: `stale-withdrawal` in the backend observations.

### F07 — Partner API can bypass reviewed-version protection

**Reproduction:** send a Partner cancellation for a booking at version 7 without `expectedVersion` or a versioned selection. The service accepts a pending full-party request. The API schema permits the same omission; only Admin is required to supply a reviewed version.

The current standard UI sends a version. This is a backend gap affecting stale/integrating clients, not a demonstrated privilege escalation or cross-company access bug.

**Fix:** require a reviewed version for Partner-originated cancellation requests too. Keep automatic system cancellation on a separate trusted internal path. Require exact versioned selection for partial cancellation, and test a party change between review and submission.

Sources: [booking-exception-workflow.service.ts:80](D:/project/apps/api/src/modules/bookings/booking-exception-workflow.service.ts:80), [booking-draft.routes.ts:801](D:/project/apps/api/src/modules/bookings/booking-draft.routes.ts:801). Evidence: `partner-unversioned-cancellation`.

### F08 — A cancelled free infant is not recognised as a partial cancellation in the list

**Reproduction:** cancel only a zero-priced infant from a booking with paying adults. The infant is correctly removed and the cancellation history remains. Cancelled monetary entitlement is 0.00, however, so the list says `isPartiallyCancelled = false` and its restoration capability says false. The authoritative status/restoration context correctly contains the cancelled infant and allows a request.

**Fix:** derive remaining cancelled guests from cancellation/restoration records, not `cancelledEntitlementAmount > 0`. Apply the same result in the row badge, action visibility and capabilities. Include free children, infants, comped guests and fully discounted bookings in regression tests.

Sources: [booking-lifecycle.service.ts:193](D:/project/apps/api/src/modules/bookings/booking-lifecycle.service.ts:193), [booking-status-capabilities.ts:10](D:/project/apps/api/src/modules/bookings/booking-status-capabilities.ts:10). Evidence: `zero-price-partial`.

### F09 — An earlier partial cancellation becomes a false full-cancellation banner after completion

**Reproduction:** complete a booking with active guests and an earlier partial cancellation. The booking has `approvalStatus = CONFIRMED`, `exceptionStatus = NONE`, `completionStatus = COMPLETED`, yet the cancellation workspace displays **Booking Cancelled**.

**Cause:** the banner also appears when approved cancellation history exists and the booking is no longer “active”. Completion makes `active` false, even though the remaining guests were not cancelled.

**Fix:** show full cancellation from the actual exception status. Present completed status and partial cancellation history separately, with active/cancelled guest counts.

Source: [booking-cancellation-workspace.tsx:509](D:/project/apps/web/components/booking-cancellation-workspace.tsx:509). Evidence: [completed-partial-label.png](D:/project/artifacts/booking-flow-audit-2026-10-25/completed-partial-label.png).

### F10 — A committed change is shown only as an error when refresh fails

**Reproduction:** allow a fee revision to commit, then return 503 for its following detail/history reload. The screen shows the reload error and no successful-save notice. The parent refresh callback is also after the failed reload. A user can reasonably believe nothing was saved and try again.

**Fix:** record the mutation result separately from the subsequent refresh. Say **“The change was saved, but the booking could not refresh. Retry refresh.”** Retrying must only read. Preserve the reason and the idempotency key where a mutation result is uncertain. The newer status-correction dialog already demonstrates this distinction correctly.

Source: [booking-cancellation-workspace.tsx:365](D:/project/apps/web/components/booking-cancellation-workspace.tsx:365). Evidence: [save-refresh-ambiguity.png](D:/project/artifacts/booking-flow-audit-2026-10-25/save-refresh-ambiguity.png).

### F11 — Booking and cancellation support different party sizes

**Reproduction through authenticated HTTP:** create a 101-adult draft → **201**; submit → **200**; Admin confirm → **200**. Send the full selected guest list to cancellation preview → **400**, “The booking draft request is invalid.” The actual cancellation UI selects all guests on opening and therefore starts with this invalid request.

**Cause:** booking counts accept up to 10,000 per age, but cancellation ordinal selections are limited to 100. Switching from GET to POST for a long query does not remove that schema limit.

**Fix:** decide and enforce one supported party-size contract across creation, amendment, document slots, cancellation and restoration. If large groups are supported, provide scalable selection and a versioned full-party operation without silently dropping guests. Do not bypass the exact-guest selection protection for partial cancellations.

Source: [booking-draft.routes.ts:775](D:/project/apps/api/src/modules/bookings/booking-draft.routes.ts:775). Evidence: `large-party-http`, [large-party-cancellation.png](D:/project/artifacts/booking-flow-audit-2026-10-25/large-party-cancellation.png).

### F12 — Refund wording is not supported by the financial data shown

The fee controls calculate `cancelled entitlement - fee` and label it **Net partner refund**. Other descriptions promise a full refund or say money is credited back. The component does not check wallet funding, actual collections, payments or previous recognition. An unpaid postpaid booking can have no refundable cash; cancellation may simply remove entitlement and leave a fee payable.

**Fix:** distinguish cancelled tour value, retained fee, value released, actual wallet refund and change in interparty balance. Use “refund” only where the reviewed funding/financial impact supports it. Keep expected FP collection separate from money actually received.

Sources: [cancellation-fee-controls.tsx:128](D:/project/apps/web/components/cancellation-fee-controls.tsx:128), [cancellation-fee-controls.tsx:419](D:/project/apps/web/components/cancellation-fee-controls.tsx:419), [booking-settlement.md](D:/project/docs/booking-settlement.md). Evidence is source/financial-contract review; it is not a claim that a real cash refund was incorrectly paid.

### F13 — Validation messages do not identify what to correct

**Reproduction through authenticated HTTP:** submit `adultCount = -1` to draft creation. The response is 400 with **“The booking draft request is invalid.”**, without field errors. The same generic draft wording is used for a rejected cancellation guest selection. These messages do not explain the actual restriction or identify the field.

**Fix:** use shared booking validation responses with field paths and clear messages. Examples: “Adult count must be a whole number between 0 and the supported maximum”, “This booking changed; reload the guest selection”, and “Enter a cancellation fee with no more than two decimal places.” Map errors to the matching form field, retain inputs and focus the first invalid field. Keep permission, session, conflict and service-unavailable errors distinct.

Source: [booking-draft.routes.ts:149](D:/project/apps/api/src/modules/bookings/booking-draft.routes.ts:149). Evidence: `validation-http` and `large-party-http`.

### F14 — Narrow mobile booking history has horizontal overflow

**Reproduction:** open booking details/history, load the Booking changes category, resize to 320px, wait 700ms for the layout to settle and scroll the history into view. The history container is **236px** wide and its content is **258px** wide. The overflowing region is its category/filter toolbar. The failure reproduced in the original signed-in suite and the independent current replay. The details header also crowds a long reference/status in the captured narrow layout.

**Fix:** allow history controls to wrap/shrink within the dialog, give flexible children `min-width: 0`, and ensure the reference and status have a defined wrapping/truncation layout. Keep all controls reachable without horizontal clipping. Recheck 320/375/390px, keyboard operation and RTL.

Evidence: [history-dimensions.json](D:/project/artifacts/booking-flow-audit-2026-10-25/history-dimensions.json), [mobile history screenshot](D:/project/artifacts/booking-flow-audit-2026-10-25/current-e2e-results/history-current-replay-his-7b8ec-and-safe-Partner-visibility/history-overflow-320.png). Relevant component: [booking-history-timeline.tsx](D:/project/apps/web/components/booking-history-timeline.tsx).

### F15 — Cancellation can be dismissed during a pending save

The cancellation panel tracks its own busy state, but the enclosing BookingTable cancellation dialog has an unconditional Close action and closes on `onOpenChange`. The parent does not receive the busy state.

**Reproduction:** render the real cancellation panel and DialogRoot with the same parent close wiring, hold the fee mutation, then press Close. The dialog disappears while the request is pending. Releasing the held request commits the mutation after dismissal. This focused test verifies the real components and the production wiring pattern; it is not an independently driven full BookingTable save-race test.

**Fix:** propagate busy state to the owning dialog and block Close, Escape and outside dismissal during a mutation. Add a guard for unsaved fee/reason inputs, and keep a clear recovery path if the write result is uncertain.

Source: [booking-table.tsx:2414](D:/project/apps/web/components/booking-table.tsx:2414). Evidence: `busy-cancellation-close` in the UI observations.

### F16 — Invalid money input produces a plausible preview

**Reproduction:** enter `12abc` as a custom fee. The live preview shows **12.00 USD**, Save stays enabled, and no inline validation error appears. The server schema would reject the original string. The same parser silently clamps negative, excessive or out-of-range values in other fee modes, so the displayed value can fail to represent a valid command.

**Fix:** use a strict shared decimal parser rather than `parseFloat`. Validate decimal precision, bounds, percentage range and consumed-service floor before enabling submission. Show a field-level error instead of silently converting or clamping invalid text. Preserve the draft while the user corrects it.

Source: [cancellation-fee-controls.tsx:45](D:/project/apps/web/components/cancellation-fee-controls.tsx:45). Evidence: [invalid-fee-preview.png](D:/project/artifacts/booking-flow-audit-2026-10-25/invalid-fee-preview.png).

## What is working well in the cases exercised

1. **Admin and Partner creation:** the updated signed-in journeys verify current guest/hotel inputs, required options, live Partner override prices, additional passengers, collection inputs and submission. The Partner journey ran at phone width; the Admin journey ran at desktop width.
2. **Quotes and price recovery:** valid quotes match the selected Partner/options; quote failures are visible and retryable; older responses cannot replace newer prices. Unsaved quote reads do not create bookings.
3. **Tenant and permission enforcement:** the fresh access/HTTP run verifies real sessions, company boundaries, staff assignments, suspended/expired access and restricted financial actions. The new issues above do not demonstrate cross-company disclosure.
4. **Seat allocation:** held and confirmed capacity, dated limits on otherwise unlimited tours, daily/departure constraints, last-seat races and rollback preserve allocations in the passing cases.
5. **Initial review:** Partner corrections, Admin review of current versions, changes requested, rejection and initial withdrawal preserve references/history and release or reallocate holds through the intended path.
6. **Confirmed amendments:** proposals do not overwrite accepted details or take proposed seats. Revision/withdrawal, stale proposal rejection, competing decisions, impact revalidation and transaction rollback are covered.
7. **Frozen commitments:** ordinary catalog changes do not silently replace accepted prices, duration, start/end, requirements or cancellation policy. Authorized timing changes use backend recalculation, including timezone/DST tests.
8. **Document rules:** passenger/booking scope, age-level REQUIRED/OPTIONAL/NOT_REQUIRED, permitted file operations, rejection/replacement, waivers and departure locks have substantial passing backend coverage.
9. **Readiness:** exact missing items persist, warnings deduplicate, stale/failed evaluations remain visibly unverified/retryable, and completed bookings retain missing-requirement warnings.
10. **Departure cancellation:** missing required unwaived documents cancel before delayed completion, use the accepted policy, release capacity and avoid duplicate actions. Hotel/room gaps alone do not trigger that document-cancellation rule.
11. **Cancellation locking:** pending requests lock unrelated detail, pickup, document, waiver and extra-consumption mutations; rejection/withdrawal re-enable otherwise permitted operations.
12. **Partial-cancellation allocation:** accepted age prices, selected unconsumed passenger extras, retained fixed/per-unit extras and consumed-service protection pass their exercised cases. Earlier decisions remain recorded.
13. **Full cancellation and finance:** cancellation decisions, compensating postings, wallet reconciliation and finance retry behavior have passing coverage. The main financial defects found are in review/preview correctness, not a demonstrated ledger arithmetic corruption.
14. **Restoration:** selected guests, fee reversal allocation, repeated restoration, capacity exhaustion, insufficient prepaid funding, accepted archived extras and explicit postdeparture document waivers are covered.
15. **Real cancellation/restoration UI:** a Partner free full cancellation released its three seats; a request for one adult left the cancelled booking unchanged; the owner followed the Approval Queue link and approved; exactly one adult and one seat were restored, with 150.00 USD of cancelled entitlement remaining.
16. **Restoration deadlines:** requests expire at departure and cannot be approved afterward; owner-only independent corrections remain a separate audited path.
17. **Operational completion:** frozen-end completion remains independent of financial posting; otherwise eligible missing hotel/room cases complete with warnings. Cancelled bookings remain excluded.
18. **History:** immutable accepted revisions/decisions and compensating financial entries are protected. The signed-in history test reached all 41 correction records over two pages before its mobile overflow assertion failed. API tests cover Partner-safe projection/redaction.
19. **Live updates:** transactional booking signals, assignment-aware delivery, access revocation and read recovery have passing coverage. External SMTP delivery was not exercised.
20. **Status correction dialog:** retained reasons after conflict, invalid preview blocking, duplicate-save protection, busy-close protection and the saved-but-refresh-failed distinction work in its dedicated component checks. Its settled desktop/mobile RTL rendering passed the focused rerun.

## Scenario coverage matrix

“Covered” is representative automated coverage of this behavior; it does not mean every Cartesian combination of currencies, states, dates and roles was run. “Finding” points to a demonstrated gap. “Follow-up” identifies an unresolved contract or environment test.

| Area | Cases checked | Result / evidence family |
| --- | --- | --- |
| Entry points | Admin booking, Partner tour booking, existing draft, booking deep links, cancellation deep link, restoration queue link | Creation and live cancellation replays; old draft assertions partly stale |
| Required inputs | Guest/contact/hotel, zero/negative/fractional counts, required options, invalid identifiers | Core suites; F13/F16 for clear server/fee validation |
| Party sizes | Adult/child/infant, mixed ages, zero-price infant, passenger selection, 101 guests | Core suites; F08/F11 |
| Catalog access | Published/blocked access, Partner groups and date access, unrelated company | Related catalog/API checks |
| Availability | Closed/stopped/suspended dates, cutoff, requested dates/departures, on-request, exact slots | Capacity/amendment/catalog suites |
| Capacity | Daily/departure counts, guests and other charging/capacity modes, last seat, held/confirmed/released | Core suites |
| Pricing | Global/Partner override, selected options, extras, required groups, stale price | Core and current signed-in creation replays |
| Currency | Frozen rate, currency consistency, non-USD wallet/collections, unavailable conversion | Related finance/wallet suites; F05 in fee UI |
| Promotions/adjustments | Authoritative quote, drift/review token, accepted revisions and amendments | Core API suites |
| Duplicates/retry | Duplicate acknowledgement, double approval, idempotent correction, competing writes | Core suites |
| Initial request | Submit/review/request changes/resubmit/reject/withdraw; same reference | Core lifecycle/Partner editing suites |
| Waiting Partner edit | Preview/version, hold reallocation, rollback on insufficient capacity/funding | Core suites; two wallet fixtures need current section identifiers |
| Confirmed edit | Partner hotel/contact/notes as proposals; owner correction permissions | Core suites; older direct-Partner-edit tests are stale |
| Amendment decisions | Approve/reject/withdraw/replace, old request, changed quote/FX/availability/docs | Core suites |
| Timing | Frozen start/end, explicit timing moves, Cairo DST | Core impact/completion suites |
| Languages | Unsupported language rejection; supported language without individual assignment | Current behavior covered; scheduling-policy contradiction needs decision |
| Documents | Allowed type/size, required slots, optional/waived ages, rejection/replacement, deletion | Core document suites; real external scanner/storage not certified |
| Warnings | Exact missing item, 12-hour boundary, deduplication, mandatory recipients | Readiness/notification suites |
| Departure | Initial unconfirmed vs confirmed, approved interval during pending amendment, delayed worker | Core workflow/readiness suites |
| Pending cancellation locks | Booking, pickup, docs/review/waiver, consumed extras, amendment interaction | Core cancellation/amendment suites |
| Free cancellation | At least 24h, full/partial, no duplicate posting | Core suites and live UI journey |
| Late cancellation | Partner request, required note, Admin apply/waive/override/reject | Core suites; review UI F04/F05 |
| Postdeparture | Partner request while eligible, Admin decision, end-of-tour restrictions | Workflow/cancellation suites |
| Cancellation withdrawal | Pending, already decided, automatic case, competing decisions, replacement case | Core races; F06 |
| Reviewed booking version | Stale Admin decisions, versioned Partner UI | Core suites; unversioned Partner API F07 |
| Guest selection | Adults/children/infants, exact ordinals, duplicate/out-of-range, stale party | Selection/cancellation suites; F08/F11 |
| Fee methods | Policy/free/full/percent/fixed/custom/reduction/age fees | Backend covered; frontend F03/F04/F05/F16 |
| Fee revision | Repeated edits, linked reversals, consumed floor, after restoration | Workflow/status suites; F03 and real posting reproduction |
| Paid extras | Accepted age rates, ambiguous participant allocation, consumed/archived extras | Paid/age-extra/status suites |
| Collection effects | Requested vs actual money, FP collection recognition, excess and reversal | Wallet core cases pass; legacy collection fixture needs valid frozen data |
| Wallet cancellation | Full/partial, fee retention, refund/reconciliation, non-USD | Wallet booking checks pass for these cases |
| Restoration | All/subset/repeated, previously restored guest, partial/full cancellation histories | Status/workflow suites and live UI |
| Restoration funding/seats | Other bookings take seats, insufficient funds, no partial write on failure | Status/workflow suites |
| Restoration requests | Pending/reject/withdraw/approve/expire/supersede, before/at departure | Status suites and real Approval Queue journey |
| Owner status change | Completed→Cancelled, past restore→Completed, no early Completed target | Status suites |
| Missing requirements | Ready, waived, optional, hotel, room, docs, all missing, malformed policy | Durable readiness/completion matrix |
| Operational vs finance | Completion without silent ledger settlement or capacity release | Core completion/status suites |
| Retention | 24h cleanup, storage retry, preserved history, claimed/deleted file restoration | Workflow tests; external deployment operations not exercised |
| Search/paging | Exact rank, >1000 matches, scoped counts/cursors, status-filter combination | F01/F02; otherwise broad paging checks pass |
| Activity/history | Multiple pages, safe names/actors, Partner redaction, immutable evidence | API coverage; mobile F14 |
| Recovery | Failed/malformed reads, stale response, expired session, failed save, failed post-save refresh | Maintained fixtures; cancellation F10 |
| Close/keyboard | Focus return, Escape, busy save, cancellation parent close | Status dialog passes; cancellation parent F15 |
| Responsive/localized | Desktop, Partner mobile, 320px history, Arabic RTL dark status dialog | Creation/status pass; F14; linguistic/physical-device coverage limited |

## Test execution and remaining test defects

| Run | Reported result | Interpretation |
| --- | --- | --- |
| All API unit tests | 242 passed / 243 | One nonproduction fatal-diagnostic test mismatch; not a booking flow failure |
| All booking-module integration files, including runner-isolated files | 272 passed / 282 records | Ten failed records correspond to eight leaf failure causes; see disposition below |
| Maintained component/browser group | 136 passed / 145 | Nine failures; contrast passed a settled rerun; other failures contain stale fixture/UI expectations |
| Related catalog/finance/wallet/notification APIs | 19 passed / 27 initially | Origin configuration caused wallet HTTP failures; two wallet tests use retired section names; collection fixture lacks frozen departure |
| Fresh isolated access + wallet HTTP | 17 passed / 17 | Resolves the wrong-origin and shared-mail-backlog failures; real sessions/permissions exercised |
| New backend edge/financial/HTTP reproductions | 9 passed / 9 | Includes parent record; confirms bugs, correct backend financial arithmetic and real 101-guest HTTP flow |
| New cancellation UI reproductions | 8 passed / 8 | All eight defects/patterns demonstrated; not eight fixes |
| Settled status-dialog accessibility/layout rerun | 1 passed / 1 | No axe violations in the settled desktop dialog; mobile Arabic/dark fit checked |
| Original selected signed-in browser suite | 2 passed, 8 failed, 6 not run | Stopped after eight failures; failures retained, not presented as a complete pass |
| Current signed-in replays, final run | 4 passed, 1 failed | Admin desktop creation, Partner mobile creation, price-error/race recovery and live cancellation/restoration pass; settled mobile history overflow remains |
| Production build | Passed, all 5 build tasks successful | Dedicated `.next-booking-audit` output; no deployment |

Broad booking integration failure dispositions:

1. `booking-amendment-impact.integration.test.ts`: old exact-departure scheduling expectation conflicts with current supported-language/optional-assignment behavior. This needs a product-rule decision, below.
2. `booking-business-redesign.integration.test.ts`: old error-text expectation for Partner changes no longer matches the current all-Partner-changes-require-review contract.
3. `booking-lifecycle.integration.test.ts`: fixture attempts to configure retired `NO_SHOW` rules.
4. `booking-quote-preview.integration.test.ts`: fixture submits without the now-required hotel.
5. `booking-withdrawal-cancellation.integration.test.ts`: fixture attempts confirmation without the required hotel.
6. `meeting-remediation-regressions.integration.test.ts`: Confirmed search is a real defect, F01.
7. Another case in that meeting suite creates the retired `NO_SHOW` action and stops before its old decision assertions.
8. `booking-amendment-retirement.integration.test.ts`: expects a direct Partner confirmed-detail change where the current contract requires review.

Other quality follow-up:

- The unit fatal-error check expects all environments to suppress a synthetic secret, while the implementation explicitly logs raw errors outside production. The production branch is different; this run is not evidence of a production secret leak. Reconcile the test with an explicit safe diagnostic policy.
- Two wallet scenarios use `TRAVELERS` where the current change-request contract uses `GUESTS`. Their later assertions were not reached in this run.
- The legacy customer-collection fixture creates confirmed bookings without a frozen departure. It fails with `DEPARTURE_MISSING`; it must use a valid legacy/frozen fixture before its later settlement cases can be certified through that test.
- Several component fixtures do not provide current date-availability data, so guest/extras sections remain correctly locked. Others still expect row prices that were removed. Update the fixture contracts and preserve the original intent.
- The original signed-in suite contains old exact labels, an ISO display-date expectation despite numeric DD-MM-YYYY, a removed “Continue to extras” button, and a removed aggregate impact row. Audit replays updated only selectors/valid fixture inputs needed for the exercised current journeys. Original test files and application code were not edited to manufacture a pass.
- An access-mail assertion failed in the accumulated schema because its bounded dispatcher did not reach its newly created row. The same access and wallet HTTP files passed 17/17 in a new owned schema.

Do not ignore or delete these tests to obtain a green result. Update outdated business/UI expectations, isolate shared-state fixtures where required, and keep the newly demonstrated product regressions.

## Product decisions and enhancements

### Resolve the guide-language policy contradiction

The workflow documentation says Partners may choose only a language scheduled for the exact departure. The current UI and backend permit a supported tour language without an assignment and explicitly say operations can arrange it. `validateBookingGuide` returns no assignment in that case; amendment impact reports language scheduling as not required. Newer tests expect this optional behavior, while an older integration test expects rejection.

The current implementation is internally consistent about permitting an unassigned supported language. **It cannot be called correct against both policies.** Confirm whether the intended rule is optional operations assignment or mandatory scheduled language. Then align Admin controls, Partner guidance, preview, documentation and tests. Do not accidentally impose a new booking blocker while repairing unrelated bugs.

### Improve the existing cancellation workspace rather than adding a separate page

Recommended design:

- Keep guest selection, policy, fee override, clear reason and final reviewed impact together.
- Use one backend-reviewed impact for normal cancellation, pending decisions and fee revisions: exact case, remaining cancelled guests, entitlement, retained consumed extras, accepted FX, fee and actual financial effect.
- Make the final confirmation state **which guests**, **which charge**, **which currency**, **what happens to seats**, and **whether there is an actual refund or only a balance adjustment**.
- Distinguish “Cancel selected guests” from “Cancel all remaining guests”; avoid a partial action that appears to cancel the whole booking.
- Show the automatic document deadline and consequence with the exact missing items. Preserve the distinction between missing hotel/room and documents that trigger cancellation.
- Hide or explain restoration actions after their deadline instead of offering a control that immediately rejects. Keep historical no-show evidence readable, while retiring new-action copy that still recommends a no-show workflow.
- Keep read-only history available from a closed booking; show operational and financial status separately.
- Add an unsaved-input guard and a saved/refresh-failed state consistently across cancellation panels.

### What to remove or consolidate

- Remove duplicate client-side authoritative fee calculations after a backend-reviewed impact is available.
- Remove unconditional refund promises and dollar-sign-only labels for non-USD settlement amounts.
- Remove the full-cancellation banner derived from “some approved cancellation exists”.
- Remove incompatible party limits across the booking lifecycle, or define one clear supported limit consistently.
- Consolidate generic draft errors into field-specific booking/cancellation errors.
- Retire obsolete new no-show actions/fixtures; preserve historical records and financial identifiers.

## Recommended remediation order

1. **Correct and bind cancellation review amounts:** F03–F05, F12, F16. Add real-backend comparisons for every fee mode, partial restoration and frozen currency conversion.
2. **Close request concurrency gaps:** F06–F07. Include case identity, reviewed versions, idempotency and competing withdrawal/replacement decisions.
3. **Repair booking discovery and selection:** F01–F02, F08, F11. Check every status + search + assignment scope and the supported party-size boundaries.
4. **Finish state clarity and recovery:** F09–F10, F13–F15. Re-run mobile/RTL, keyboard, save/refresh failure and busy-close cases.
5. **Align the business rule and test baseline:** resolve the guide-policy contradiction, repair stale fixtures without weakening behavior checks, and rerun the full booking/related suites plus signed-in journeys.

## Limits of this audit

This is substantial local evidence, not proof that every possible input and timing combination is bug-free. The scope includes the statuses and major Admin/Partner/cancellation scenarios requested, with explicit findings and gaps above. It does not certify physical devices, Safari/Firefox, a production multi-instance worker setup, live SMTP delivery, real external antivirus scanning, or private S3 retention/versioning in a deployed environment. Some of those services have unit/mock coverage but were not exercised against a live provider here.

No application booking, receipt, financial history or historical inconsistency was repaired. Only disposable test data and audit artifacts were created. The owned main test schema, containing 955 remaining fixture bookings, was dropped after verification. Five locally stored files registered to that test schema were removed; audit screenshots, traces and reports remain. The fresh access test schema was also dropped by its runner. The audit browser services stopped; the existing application services remain available on ports 3000/4000. See [cleanup.json](D:/project/artifacts/booking-flow-audit-2026-10-25/cleanup.json).
