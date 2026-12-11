# Booking and money-flow audit — 10 November 2026

> Historical pre-fix audit. The user subsequently authorized implementation of these 12 findings. See [financial-flow fixes and verification](financial-flow-fixes-2026-11-10.md) and the updated operating guide for the resulting behaviour. The findings and measurements below preserve what was observed before those fixes.

## Verdict and scope

**Do not treat the current version as ready for unattended live financial operations.** The normal flows have useful integrity protections and passed focused regression tests, but the sweep and withdrawal/month-end interaction expose meaningful money-handling defects. Financial-review resolution also needs an accessible, explicit user flow.

This audit covers the current local working tree, including existing uncommitted work, rather than just HEAD `84e48d3184c0196f91b9f8295dd7d6df183511ff`. It traces booking approval, pricing snapshots, collections, automatic completion, corrections, cancellation/restoration, Finance, monthly close, Wallet funding/withdrawals/recovery, statements, disputes, permissions and relevant performance paths.

Read [the operating guide](booking-finance-wallet-statements-guide-2026-11-10.md) for the business rules and examples. This report separates reproducible defects, source-confirmed workflow gaps and improvement recommendations. It does not promise that every possible production concurrency or permission combination has been proven safe.

**No product code was fixed, committed, merged or pushed during this audit.** Existing working changes were preserved. New work consists of these documents and ignored audit fixtures/evidence. Tests used owned disposable `fp_test_*` schemas and fictional accounts; no active application business data was modified.

## Findings and recommended changes

### F1 — High: Sweep creates Wallet funds without regular credit safeguards

Type: financial integrity and permission defect. Confirmed with isolated services and authenticated HTTP.

The regular Finance transfer allocates verified, unreserved credit and checks related holds/reviews/disputes. `sweepPartnerCommercialCredits` instead sums negative currency balances and moves the full credit into Wallet without consuming the source through the regular allocation service.

Tested examples:

- A −$100 manual Finance adjustment had **$0 eligible credit**, yet sweep created **$100 available Wallet funds**.
- A $100 Finance credit fully reserved for a pending Finance withdrawal still became **$100 available Wallet funds**. The original **$100 payout reservation remained**. Both workflows now refer to the same economic source.
- The route is classified as `finance.record`; the regular Wallet transfer uses Wallet permissions. A staff user granted only `finance.view` and `finance.record` received **403** from ordinary Wallet access, but **200** from the sweep route, which credited Wallet **$100**. This permission gap was confirmed with a real authenticated HTTP request.

The separate implementation also omits the normal eligibility query's financial-review, unposted-booking and unresolved-dispute checks. These omissions are source-confirmed; not every omitted condition was separately exercised in HTTP.

**Recommended fix:** remove this alternate money path or route it through the same eligibility, restriction and allocation functions as a normal transfer. Require explicit Wallet-transfer capability, preserve per-source allocations and use an idempotent request identity. A bulk action must perform the same checks per company/currency and return clear skipped reasons.

**After fixing:** held, unverified or disputed credit stays unavailable. One $100 source cannot fund both an outstanding payout and another Wallet transfer. This affects the visible result and backend safeguards; it is not merely configuration.

Sources: `apps/api/src/modules/wallet/wallet-finance.ts` (`financeEligibility`, `allocateCredit`, sweep functions); `apps/api/src/modules/finance/commercial-fx.routes.ts` sweep routes; `packages/access/src/policy.ts` Finance/Wallet permissions.

### F2 — High: Month-end consumes payout-held money and can hide the resulting debt attribution

Type: financial cross-flow defect. Confirmed end to end with a real payout request, approval, processing and verified finalization.

Test sequence:

1. Wallet total $200; withdrawal reserves all $200.
2. Month-end closes a $100 Finance bill using **total**, not unreserved funds.
3. Wallet becomes total **$100**, reserved **$200**, available **−$100**. Monthly overdue is empty because close considered the original $200 sufficient.
4. The same withdrawal can still be approved/started and recorded PAID for $200.
5. Wallet becomes **−$100**, but monthly overdue remains empty.

There is a real $100 negative Wallet balance, so the debt is not erased from the journal. The missing attribution and the compromised payout hold are the defect. A user relying on the monthly-overdue list can misunderstand the account.

**Recommended fix:** define and enforce one funding-priority policy under the company finance lock. Pending payouts must retain backing, or be explicitly revalidated/requoted before bank execution; unpaid monthly amounts must retain correct attribution. PROCESSING/unknown bank payments need reconciliation rather than silent cancellation. Record actual paid bank outcomes truthfully even when a prior bug or external variance created a deficit.

**After fixing:** a monthly bill cannot silently spend money promised to a withdrawal. Wallet total, reservations and debt breakdown remain explainable after both operations. Backend accounting and visible balances change.

Sources: `monthly-finance.service.ts` (`closePartnerFinanceMonth`); `wallet-payout.ts` (`transition`, `paid`); `wallet-core.ts` (`assertOutgoing`, `balance`).

### F3 — High: Approve-with-reason financial reviews lack an initial UI action

Type: source-confirmed workflow gap; not a new browser usability test.

The worker deliberately leaves collection shortfalls or expected/actual mismatches for explicit approval. The Finance review queue links to the booking. In `booking-table.tsx`, the completion handler can open an approval dialog, but its only actual invocation is the button **inside that same dialog**. No row action calls it to open the dialog initially. The collection panel supports recording/correcting/reconciliation, but does not supply the missing initial completion approval action for an unposted review.

Example: B2B $100, expected FP $150, actual $30. The worker returns REVIEW_REQUIRED. If the admin agrees that only $30 was collected and accepts the $70 receivable, there is no ordinary initial “Approve financial exception” action wired to that completion handler. Changing real collections to an untrue amount is not a valid workaround.

**Recommended fix:** add a permission-gated explicit financial-review action from the queue and booking detail. Show reason codes, actual versus expected amounts and resulting Finance/Wallet change. Require the deliberate reason and handle hard blockers separately. Recheck the state/version on submit.

**After fixing:** admins can resolve legitimate shortfalls without direct API calls or invented collection records. Requires a visible UI change plus route/service consistency.

Sources: `apps/web/components/booking-table.tsx` (`handleCompletionAction`, `rowActions`, completion review dialog); `finance-workspace.tsx` review links; `booking-completion.service.ts` review logic.

### F4 — Medium: Single completion silently supplies the approval reason

Type: validation/audit consistency defect. Confirmed with both service calls and authenticated HTTP.

The single-complete route turns an omitted/null reason into “Completed by Platform Admin - post-completion collection permitted.” Thus a request with `{}` can approve a nonblocking collection discrepancy. The worker and bulk-complete service, with no supplied reason, instead return REVIEW_REQUIRED. Hard blockers remain blocked; this is not a claim that every invalid collection can be approved.

Example reproduced: expected $150, actual $30 → direct service without reason REVIEW_REQUIRED; with the route's canned reason COMPLETED and the review becomes RESOLVED. An authenticated POST with `{}` also returned 200/COMPLETED and saved that generic reason.

**Recommended fix:** pass the caller's actual optional reason unchanged. Require an explicit approval decision after showing the discrepancy. Apply the same policy to single/bulk/background paths; retain the real deciding user and reason.

**After fixing:** opening/completing a booking cannot silently stand in for informed exception approval. This changes approval UX and audit quality, not the settlement arithmetic.

Source: `apps/api/src/modules/bookings/booking-draft.routes.ts` single `/complete` and `/bulk-complete`; `booking-completion.service.ts`.

### F5 — Medium: Bulk sweep adds different currencies while choosing companies

Type: financial-selection defect. Confirmed with isolated data.

`sweepAllCommercialCredits` groups only by company and sums signed face values across currencies before calling the per-company sweep.

Example tested: USD −100 credit and EUR +200 debt. Bulk selection calculates −100 + 200 = +100 and skips the company, although the per-company action finds and sweeps $100 USD. With the configured 2 EUR/USD rate, the raw-number comparison also differs from a converted economic net. Policy may prohibit cross-currency use or allow separate currency treatment, but neither is represented by adding raw amounts.

**Recommended fix:** select by company **and currency** using eligible credit, then apply the same explicit cross-currency debt policy as normal transfer. Convert only through a recorded rate when conversion is actually intended. Report which currencies were skipped and why.

**After fixing:** bulk and single actions give consistent policy-based results. No currency face-value summation.

Source: `wallet-finance.ts` (`sweepAllCommercialCredits`).

### F6 — Medium: Paid payout's saved balance snapshot still includes the consumed hold

Type: reporting/UX defect. Confirmed by comparing operation snapshot with live balance.

`operation` snapshots a reserved-balance change only for BOOKING_CAPTURE. Payout finalization creates its operation first, then marks the payout reservation CAPTURED. Its immutable snapshot therefore retains the hold and shows the wrong available movement.

Example tested: total $100, held $100, pay $100 → live total $0 / reserved $0 / available $0. Saved payout snapshot says total $0 / **reserved $100 / available −$100**. The UI reads these snapshots in transaction details. The live cash total is correct; the historical explanation is wrong.

**Recommended fix:** calculate the reservation impact as part of the same financial operation and snapshot the complete committed event. Do not silently rewrite immutable old snapshots; add a displayed reconciliation/annotation for existing history if needed.

**After fixing:** transaction details agree with the balance effect users actually experienced.

Sources: `wallet-core.ts` (`operation`); `wallet-payout.ts` (`paid`); `apps/web/components/wallet-workspace.tsx` balance snapshot details.

### F7 — Medium: Deducted bank fee is classified as FX clearing

Type: accounting classification issue; partner balance arithmetic remains balanced. Confirmed with isolated postings.

For a USD $100 withdrawal with no route fee, actual bank payout $90 and declared deducted bank fee $10, the operation posts:

| Account | Amount |
| --- | ---: |
| WALLET | −$100 |
| OFFLINE_CLEARING | +$90 |
| FX_CLEARING | +$10 |
| FEE_CLEARING | $0 / absent |

The fee exists in metadata and UI, but the journal residual is an FX-clearing amount even with no currency exchange.

**Recommended fix:** distinguish route fees, actual bank-deducted fees and FX variance in explicit postings and reconciliation. Define how excess/combined variances are explained and retain the actual received amount. Use an additive correction for historical classified entries if needed; do not edit journals.

**After fixing:** fee and FX reports reflect the recorded reason for the difference. No extra $10 Wallet refund should be created for a fee intentionally borne by the partner.

Source: `wallet-payout.ts` (`paid`, fee/shortfall handling).

### F8 — Medium: Missing one FX configuration breaks the whole monthly summary

Type: recoverable-configuration UX/API resilience defect. Reproduced.

A company with Wallet $200 and outstanding GBP 25 but no general GBP rate triggers MONTHLY_FX_REQUIRED from `monthlyFinanceSummary`. The service returns no complete summary, although native GBP debt and USD Wallet balance are known. Refusing to close the foreign bill without an approved rate is correct; dropping the whole read summary is unnecessary.

**Recommended fix:** return available native totals and Wallet/overdue values, with a clear missing-rate marker and unavailable USD estimate for affected currencies. Keep the close blocked until configured. The UI must not show a missing estimate as $0.

**After fixing:** users can understand the account and fix configuration instead of seeing an apparently broken Finance screen.

Source: `monthly-finance.service.ts` (`generalSettlementRate`, summary `summarize`).

### F9 — Medium: A large held-review backlog can starve later financial completions

Type: scalability/business-processing defect. Confirmed with the actual worker and mocked query/completion boundaries, not 1,001 real database bookings.

The financial retry loop processes at most 10 batches × 100 rows. It starts from the beginning each run, includes rows that will remain REVIEW_REQUIRED, and keeps the cursor only within that run.

Simulation: first 1,000 rows remain held, one later row could proceed. Two runs attempted the same first 1,000 twice (2,000 attempts); the tail row was never visited. A repeated large backlog can indefinitely delay otherwise valid financial posting and Wallet earnings.

The operational job wrapper also checks `completion.failed`, but does not include the returned `completion.financialFailed` in its failure condition. Financial exceptions are logged separately, yet the job can be marked COMPLETED. Missing snapshots are excluded from the financial candidate query and require separate monitoring.

**Recommended fix:** use durable scheduled work/retry timestamps with fair claiming or a persisted pass cursor; separate human-review holds from automatically retryable work. Monitor all unposted completed bookings, age, blocked reason and financial failure counts. A successful operational pass must not imply financial success.

**After fixing:** a group of unresolved old reviews cannot stop newer bookings from being billed. Admins receive an accurate failure/backlog signal.

Sources: `booking-operational-completion.service.ts` financial retry loop; `apps/api/src/operational-jobs.ts` completion job.

### F10 — Medium: A large unpaid month closes slowly while holding the financial lock

Type: measured performance/scalability finding, not a failed arithmetic test.

An isolated local test closed **5,001 unsettled source entries** for one company/month/currency. Total $50.01, one settlement, 5,001 linked clearing entries, Wallet −$50.01: the accounting result was correct. The close itself took **104,580 ms (about 105 seconds)**, excluding fixture insertion and migration time.

The close performs per-source posting/lookup and source insertion work inside the company transaction. Other money actions for that company can wait or conflict during a long close. One local measurement does not establish a precise production limit; a 2-vCPU VPS needs its own test. The warm-summary/CSV volume test measures a different, already-settled-history path.

**Recommended fix:** batch source and bridge writes while preserving validation, source ownership, idempotency and atomicity. Reduce round trips, profile execution plans and measure lock duration. If chunking is needed, use an explicit durable closing state with correctness guarantees; do not expose half a posted bill. Add an SLO/load check for large *unsettled* months, not just history reads.

**After fixing:** month-end blocks fewer interactive actions and can handle larger partner accounts. No paid external service is required for the query/batching improvement.

Source: `monthly-finance.service.ts` close source loop and `ledger-posting.ts`. Evidence: `open-month-volume.json`.

### F11 — Medium: Statements and monthly Finance use different calendar/attribution rules

Type: reporting consistency and UX improvement; not duplicate money or broken UTC arithmetic. Reproduced boundary example.

Statements use raw UTC posting periods; monthly Finance uses Africa/Cairo. Finance history can attribute monthly clearing to its original source month, while a statement records that clearing's actual posting time.

Example tested: 31 October 2025 22:30 UTC belongs to the October UTC statement but November Cairo Finance. Users comparing “October” screens can reasonably think money is missing.

**Recommended fix:** agree one business-calendar option across both workflows, or explicitly show UTC versus Cairo and raw-posting versus attributed billing dates in headings/export metadata. Preserve issued statement boundaries; do not reinterpret historical statements silently. Offer a reconciliation view linking source entries to Wallet transfers.

**After fixing:** a time-boundary difference is explainable without manual adjustments or duplicate billing.

Sources: `partner-statement.service.ts` (`prepare`); `packages/access/src/finance-period.ts`; `finance-history.ts`; statement and monthly Finance components.

### F12 — Low: Summary and audit-clean labels overstate what was calculated

Type: UX/operating-risk improvement, source-confirmed.

The monthly summary's “All History” figure is **remaining positive outstanding sources**, not gross history, turnover, a full signed balance or a complete cash total. Settled history can be large while this figure is zero. Negative Finance credits do not appear as a negative due figure.

The empty review queue says all platform completed bookings are audited and verified. A zero count of PENDING review records cannot prove that: an unposted booking with a missing snapshot or a deferred finance exception may have no pending review record.

**Recommended fix:** label the amount “Outstanding Finance for selected period”; expose signed eligible/ineligible credit separately; show gross activity only under its own definition. Replace the empty message with “No pending financial review records” and display a separate unposted/failed completion count.

**After fixing:** users stop treating $0 due or an empty queue as proof that every booking posted or every company account is clear.

Sources: `monthly-finance.service.ts` summary; `apps/web/components/monthly-finance-panel.tsx`; `finance-workspace.tsx` empty review message and `/financial-reviews` query.

## Additional improvements and business decisions

These are recommendations or coverage gaps, not all demonstrated defects:

| Improvement | Why it matters | Example |
| --- | --- | --- |
| Explain automatic collections as assumed until verified | The agreed automation can create spendable earnings without a bank-confirmed guest payment | Show AUTO_COMPLETION provenance and an easy correct/verify action for the assumed $150 |
| Make the per-collector suppression rule explicit | A manual partner collection currently suppresses automatic FP collection creation | Partner $50 recorded does not imply FP's expected $100 was recorded |
| Distinct approval for exceptional overpayment or fee/FX overrides | A boolean supplied by the paying user is not independent dual control | Store approver, reason and scope for a payout above agreed amount |
| One account reconciliation view | Users currently have to combine source debt, Wallet, reservations, corrections and statements mentally | Link October's Finance source to November's monthly transfer and its remaining overdue |
| Paginate monthly-settlement history | The summary currently returns all settlements for a company | Multi-year/multi-currency partners should not download every month on each refresh |
| Profile Wallet/credit aggregates as lifetime history grows | Wallet balance sums postings; Finance eligibility scans/groups historical entries with allocation checks | Test 100k+ postings with many concurrent active partners and inspect actual plans before adding projections |
| Track unposted completion age and blocked reasons | “Job completed” and “review queue empty” are insufficient | Alert on a completed tour unposted for hours, missing snapshot, unavailable FX or repeatedly failing worker |
| Plan statement scale explicitly | Preparation materializes a bounded snapshot and rejects over 10,000 movements | Split a high-volume period or build a durable preparation/export job; never silently omit lines |
| Exercise real production infrastructure before launch | Isolated tests do not verify VPS storage/scanner/encryption, bank reconciliation or backup recovery | Restore the database and receipt bytes into a fresh environment and download an old authorized proof |
| Cover end-to-end approval and accessibility after fixing F3 | A service test cannot prove that a keyboard/mobile/RTL user can find and safely confirm the action | Navigate from an Arabic review notification to amounts, reason and result without using a direct API call |

## What passed and what that proves

Focused integration run: **125 test cases passed, 0 failed, 0 skipped**, across 19 selected test files. Counts include the parent/subtest counts reported by Node's runner. The selected files include:

- monthly Finance and oldest-first repayment, reversals and frozen FX;
- customer collections and settlement arithmetic;
- statement freezing, review, reconciliation and immutable history;
- completed cancellation financial reconciliation;
- Wallet funding, competing holds, source allocations, bank ownership, underpayment/returns, encryption failure, evidence reuse and private access;
- historical Wallet-booking reconciliation and the $150 → $30 → $150/zero correction paths;
- staff/assigned-booking Wallet boundaries and suspended-company access;
- booking lifecycle, capacity, status correction, business redesign and operational completion;
- collection confirmation atomicity, disputes and monthly summary/export volume.

The focused runner also completed its shared/database/API TypeScript build steps. Product UI was not changed in this audit, and no fresh whole-site browser, localization, lint, production build or penetration-test claim is made here. Existing passing tests do **not** cover all newly identified cross-flow cases; that is why passing regressions do not change the live-money verdict.

Additional audit reproductions recorded **12 observations**, including a clean automatic-completion control case, real isolated financial service calls, a real authenticated HTTP server for the sweep/approval paths, and a clearly marked mocked-boundary starvation simulation. These observations are not 12 independent defects: some exercise different aspects of the same finding. The custom assertions intentionally confirm the problematic current behaviour; their success is evidence of a bug, not a release acceptance pass.

The 8,001-row existing volume test confirmed complete stable CSV export in at most 500-row batches and reuse of the settled-history projection. The separate 5,001-unpaid-source test measured the much slower monthly close; both results belong in capacity planning.

## Evidence and reproduction

Ignored local evidence directory: `test-results/booking-money-audit-20261110/`.

| File | Purpose |
| --- | --- |
| `source-hashes.json` | Fingerprint of scoped source files before audit experiments |
| `finance-suite.log` | 19 reported test cases, zero failures |
| `wallet-suite.log` | 57 reported test cases, zero failures |
| `booking-suite.log` | 49 reported test cases, zero failures |
| `reproductions.mts`, `run-reproductions.mjs` | Fictional owned-schema cross-flow reproduction harness |
| `observations.json`, `reproductions.log` | Saved actual amounts/outcomes; includes a clean automatic completion control case |
| `open-month-volume.mts`, `.json`, `.log` | Large unpaid close, time and final counts/balance |
| `cleanup.json`, `volume-cleanup.json` | Owned disposable schema cleanup records |

The runner loads connection settings privately, creates a uniquely owned local test schema, applies migrations there, uses fictional identities/receipts, disables live jobs/FX provider and external mail, and drops its owned schema in cleanup. Do not point a reproduction at production or the active demo schema. A final fingerprint comparison found **0 changed files among 338 scoped source files**.

The first test-run invocation used the wrong path convention and selected no tests; it was corrected to API-relative `src/...` paths before the successful reported runs. Early fixture failures were fixed in the ignored harness. They are not product regressions and are not included as passed checks.

## Recommended order of work

1. **Fix F1 and F2 first:** unify the sweep with proper transfer allocation/permissions, and protect withdrawals through month-end. Add concurrency/retry regression tests for both.
2. **Fix F3/F4 together:** expose intentional financial-review resolution and remove implicit canned approval. Test single, bulk and worker results against the same policy.
3. **Correct reporting:** payout snapshots, bank-fee classification, missing-FX partial summary, timezone explanations and truthful labels.
4. **Make background work fair and visible:** starvation prevention, complete financial error reporting and unposted-age monitoring.
5. **Improve large-month close:** batch/measure under the target VPS configuration while preserving atomic accounting.
6. Run focused regression + authenticated/browser permission tests, type/lint/localization/build checks and production-like month-end rehearsal. Check clean start and restored backups before launch.

Starting production from zero removes the need to repair fictional seed history, but it does **not** remove these logic defects: new real payments can encounter the same paths.
