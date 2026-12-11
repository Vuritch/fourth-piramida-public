# Booking and cancellation fixes — Admin and Partner

Audit date: 25 October 2026. Fixes completed: 26 October 2026. Scope: the 16 findings in [the booking-flow audit](booking-flow-audit-2026-10-25.md), plus two usability defects found while verifying the fixes.

## What changed

The fixes stay inside the existing Bookings, cancellation, status-correction, and restoration interfaces. They do not add a separate full page. Cancellation fees are reviewed by the backend before the interface enables a financial action. Search, cancellation identity/version checks, guest indicators, error recovery, validation, and responsive layouts were corrected.

### F01 — Searching the Confirmed filter

**Problem:** The ranked-search query did not understand the “no pending amendment/cancellation” relation filter used by Confirmed. A search could fail even when an unfiltered list displayed the booking.

**Fix:** The query compiler now handles both matching and absent related records. The Confirmed filter uses the same business predicates as the other booking reads.

**Result:** Admin and Partner can search confirmed bookings by reference. Database regressions exercise both roles and verify the exact returned booking.

### F02 — Assigned staff seeing an empty search result

**Problem:** Search limited its candidate IDs before applying assigned-staff visibility. An authorized booking below that limit could disappear, leaving a positive total, no displayed row, and no next page.

**Fix:** Staff assignment and workspace visibility now apply inside the ranked query, before pagination.

**Result:** A regression places 30 inaccessible matches ahead of the staff member's assigned booking. The search returns the assigned booking, total 1, and a correct final-page cursor.

### F03 — Approved cancellation fee revision showed the wrong amount

**Problem:** The browser used the policy fee as the cancelled tour value. For a 200.00 entitlement, a 50.00 policy fee, and a 50% revision, the preview showed 25.00 while the backend correctly posted 100.00.

**Fix:** A read-only cancellation review returns the real entitlement, policy fee, selected fee, affected counts, settlement currency, exchange rate, and released value. Fee revision and its review share the same backend basis. The interface displays these reviewed values.

**Result:** The example displays and saves 100.00. Its ledger net is also checked. A different fee submitted with the old review is rejected atomically. After selected guests are restored, later fee revisions use only the guests and entitlement still cancelled.

### F04 — Pending partial cancellation used the wrong fee basis

**Problem:** Fee controls could use all booking guests or a zero/incorrect entitlement when reviewing a pending partial request. A fee intended for one cancelled guest could appear to apply to the whole party.

**Fix:** Pending review binds to the specific pending case. Entitlement and counts come from that case. The summary at the top of the dialog follows the Admin's reviewed selection too; it no longer continues to show the original policy fee after the Admin chooses a different fee.

**Result:** For one affected adult, a 10.00 fixed fee per traveler reviews and saves as 10.00. The remaining adult continues travelling. The Partner sees the policy fee and estimated released value while waiting for the Admin decision.

### F05 — USD fees were presented without settlement conversion

**Problem:** Age-based fees entered in USD could be displayed as though they were already in the settlement currency.

**Fix:** The backend calculates the settlement amount from the accepted exchange rate. New cancellation cases retain that rate; decisions and revisions use the frozen case rate, with accepted snapshot/restoration fallbacks for older records. The browser no longer calculates this conversion independently.

**Result:** A 10.00 USD adult fee at 2.00000000 settlement units per USD reviews and saves as 20.00 EUR in the foreign-currency regression. Policy, free, per-traveler fixed, total fixed/custom, percentage, full, reduction, and age-based modes are checked.

### F06 — An old withdrawal could withdraw a replacement request

**Problem:** Withdrawing a cancellation identified only the booking. If request A was replaced by request B, a stale screen for A could withdraw B.

**Fix:** Withdrawal requires the exact cancellation case ID and reviewed booking version. Both are checked inside the transaction. Admin and Partner buttons send this metadata.

**Result:** A stale withdrawal is rejected and the replacement stays pending. Withdrawal versus approval races yield one successful decision. A closed cancellation cannot be withdrawn.

### F07 — Partner cancellation accepted a missing booking version

**Problem:** A Partner API caller could omit the reviewed version when requesting cancellation, avoiding the stale-booking protection used elsewhere.

**Fix:** Public cancellation requests require a reviewed booking version for both Admin and Partner. Internal automatic cancellation retains its separate controlled path.

**Result:** Missing versions fail with a clear reload instruction; stale versions are rejected. A request with the current reviewed version can proceed.

### F08 — Free guests lost partial-cancellation/restoration indicators

**Problem:** Partial cancellation was inferred from cancelled money. Cancelling a free infant left 0.00 cancelled value, so lists could hide the partial-cancellation indicator and restoration action.

**Fix:** List and detail projections now identify cancelled guests from approved cancellation cases and subtract restored guest slots. Positive monetary evidence remains a compatibility fallback for older records.

**Result:** A cancelled free infant retains the partial-cancellation and permitted restoration indicators. Restoring that infant removes the indicator and restores the count. This works independently of whether the guest had a price.

### F09 — Completed bookings could be labelled fully cancelled

**Problem:** Historical partial cancellation alone could trigger the full “Booking Cancelled” banner on a completed booking.

**Fix:** That banner now depends on the booking's actual full-cancellation status.

**Result:** Completed bookings retain their historical partial cancellation without being presented as fully cancelled. Approved cancellation fees remain accessible through their existing controls.

### F10 — Successful save followed by failed refresh looked like a failed save

**Problem:** Saving and reloading shared one failure path. A committed cancellation could appear unsuccessful when only its follow-up reads failed, encouraging the user to submit again.

**Fix:** The interface records save success before refreshing. If refreshing fails, it preserves the saved notice, explains that reloading failed, disables another submission from stale details, and offers **Retry refresh**. That retry performs reads only. Fee revisions also retain a stable request ID for the same submission.

**Result:** Component and signed-in browser tests force the save to succeed and the detail reload to return 503. The user sees that the change was saved. Recovery creates one revision and sends one mutation, even after retrying the refresh. Uncertain or conflicting responses require reloading before another action.

### F11 — Large bookings could not cancel the full party

**Problem:** Booking counts permitted more than 100 guests, but cancellation selection validation stopped at 100. A 101-guest booking could be accepted and then fail its default full cancellation. The POST proxy needed for larger previews was also missing.

**Fix:** Cancellation and restoration guest-selection bounds now match the supported per-age counts, up to 30,000 guest slots in total. Passenger ordinal/record limits were aligned. Both Admin and Partner have POST preview proxy routes.

**Result:** Authenticated API tests create, submit, confirm, and preview cancellation for 101 guests. A signed-in Partner browser test cancels all 101, records all affected adults, applies the free cancellation correctly, and releases capacity. The maximum configured size is a validation bound, not a load-test claim.

### F12 — The dialog promised a cash refund without settlement evidence

**Problem:** “Net partner refund” described released tour value as cash owed back even when payment, wallet funding, or collections made that interpretation incorrect.

**Fix:** The wording describes **tour value released**, with an explanation that wallet funding and recorded collections determine settlement. Pending Partner amounts are labelled as estimates. Financial posting continues through the existing funding and collection reconciliation.

**Result:** The interface distinguishes cancelled tour value from actual refund settlement. Wallet regressions verify retained cancellation fees, released funding, partial cancellation, and recognized customer collections.

### F13 — Validation errors were generic

**Problem:** Many invalid fields produced a generic booking-draft error without telling the user which input needed attention.

**Fix:** Booking routes now translate schema failures into a readable message and structured `issues` entries containing field paths and messages. Labels cover guest counts, dates, tour, Partner, contact details, hotel, version, selection, cancellation case, reason, and fees. The API client retains the field issues for callers.

**Result:** A negative adult count returns HTTP 400 with an adult-count instruction and `adultCount` field path. Cancellation validation explains decimal rules, reasons, selections, and reload requirements. Invalid user values stay visible for correction.

### F14 — History overflowed on small mobile screens

**Problem:** Actor/filter controls did not wrap at narrow widths. The booking reference/status header could also compete for space.

**Fix:** History controls wrap within the available width. Header content can wrap, and long references can break safely with space reserved for the close control.

**Result:** The live history journey passes at 320px and desktop widths. Its tests also cover older-page filtering, pagination without duplicate events, and Partner redaction of internal material.

### F15 — The cancellation dialog could close during a pending mutation

**Problem:** The inner panel tracked saving, but the parent dialog did not. Close, Escape, or an outside interaction could dismiss a money-changing operation while it was still pending.

**Fix:** The panel reports busy/dirty state to the parent. While busy, the parent hides/disables close controls and blocks Escape/outside dismissal. Unsaved edits use the existing discard confirmation. The mutation handler rejects duplicate invocation before opening its confirmation.

**Result:** Component and signed-in browser tests hold the real save request pending, check that Close is disabled and Escape keeps the dialog open, then release the save and verify one committed revision.

### F16 — Invalid fee text appeared valid

**Problem:** Partial parsing and clamping could turn inputs such as `12abc` into 12 or present another invalid input as zero. Save could remain enabled.

**Fix:** Fee fields validate the entire input. Negative values, non-numbers, extra decimal places, missing required values, and percentages above 100 block confirmation with an inline message. The latest matching backend review must also be available before saving.

**Result:** Browser tests cover `12abc`, negative amounts, three decimal places, `NaN`, `Infinity`, empty required amounts, and 101%. Malformed review responses block saving; retry can recover. Slow older review responses cannot overwrite newer input.

## Additional issues found and fixed during verification

1. **Booking row actions were clipped at ordinary desktop widths.** The action group did not wrap, leaving the “More booking actions” button outside the visible table. It now wraps within its column. The Admin request-changes journey reaches the action and continues through Partner notification, instruction-load recovery, editing, and resubmission with the same reference.
2. **History comparison labels failed contrast checks.** The small “Before” label used reduced text opacity. Its contrast was increased and its text enlarged. The live mobile/desktop history accessibility checks pass.

Cancellation withdrawal copy was also clarified: the request can be withdrawn while it remains pending. It no longer incorrectly describes departure as the universal withdrawal deadline.

## Verification and evidence

All 16 findings are fixed. Final verification passed:

| Check | Result |
| --- | --- |
| API unit tests | 243 passed, 0 failed |
| Booking and wallet integration tests, including four isolated suites | 309 passed, 0 failed |
| Cancellation/workflow/restoration component browser tests | 29 passed, 0 failed |
| Signed-in browser journeys against production builds | 12 passed, 0 failed; 0 skipped or flaky |
| API and web type checks; production builds | Passed |
| Lint, generated proxy routes, localization checks | Passed; 0 untranslated-code findings |
| Desktop and Arabic dark mobile correction accessibility scans | 0 violations |
| Existing application lifecycle diagnosis | 63 bookings inspected, 0 findings |
| Existing application readiness diagnosis | 25 active confirmed bookings inspected, 0 findings |

Exact machine-readable results are recorded in `artifacts/booking-flow-fixes-2026-10-25/verification-summary.json`. That directory also contains integration/unit/browser logs, production-build logs, screenshots, browser traces, read-only application diagnostics, and cleanup evidence. Counts above use the test runners' reported results, including parent integration tests.

The regression coverage includes submission/resubmission, confirmation, change requests, confirmed amendments, concurrent decisions, missing requirements, document deadlines and automatic cancellation, operational completion, partial/full cancellation, consumed extras, fee revisions, partial restoration, owner approval, capacity rollback, immutable commercial history, collections, and prepaid wallet funding. Permission, Partner company scope, and assigned-staff visibility are checked in their relevant suites.

Older tests were updated to exercise current approved rules: Partners propose confirmed edits for Admin approval; missing-detail warnings begin at 12 hours; hotel names are required; non-attendance uses cancellation; and supported languages do not require individual guide assignment. Assertions continue to check actual bookings, held/released seats, immutable history, financial amounts, notifications, and concurrency outcomes. The production fatal-diagnostic test now explicitly runs its child process in production mode, matching the sanitization behavior it asserts.

Integration/browser mutations used disposable local `fp_test_*` schemas. Application-data checks run inside enforced read-only transactions. The existing application records were not repaired, cancelled, restored, or migrated as part of this work.

These results establish that the reported defects and exercised regressions are corrected. They are not a guarantee about every possible untested input, external provider failure, or future change. No deployment was performed.
