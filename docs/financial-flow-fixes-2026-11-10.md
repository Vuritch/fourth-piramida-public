# Financial-flow fixes and verification — 10 November 2026

The 12 findings from the [original audit](booking-money-audit-2026-11-10.md) have been implemented in the local working tree. Existing uncommitted work was preserved. No branch was merged or pushed. This report distinguishes implemented fixes and focused passing checks from the broader browser-suite limitations below.

The [operating guide](booking-finance-wallet-statements-guide-2026-11-10.md) now describes the resulting behaviour.

## 1. Credit sweep now follows regular transfer safeguards

**Before:** a sweep moved the entire negative Finance balance into Wallet without the regular source allocations. It could move unverified credit or credit already reserved for a payout. A Finance-record staff member without Wallet access could invoke it.

**Change:** sweeps and normal transfers share the same transfer implementation. They check eligible verified credit, same-currency debt, related booking/review restrictions, unresolved disputes, account/company restrictions, enabled currencies and FX. Each consumed source is allocated and bridged out of Finance. The endpoint and button require `wallet.payout`, matching a regular transfer.

Single and bulk requests require a UUID request identity. Completed company results, including skipped results, are saved; retries cannot sweep a later deposit using the same action. Bulk selection is saved once and failed restricted companies are reported. A new intentional action after resolving an eligibility/configuration issue gets a new identity.

**After:** a $100 credit fully held for a Finance payout produces $0 additional Wallet funds. An unverified $100 manual credit also produces $0 until properly verified. A race between a payout and sweep cannot spend the same source twice. A staff member with only Finance view/record receives 403.

**Visible:** eligible amounts transfer; skipped/restricted funds remain unchanged and are reported. No extra service or subscription was added.

## 2. Withdrawal holds take priority over monthly close

**Before:** Wallet $200 with a $200 withdrawal hold could be charged a $100 monthly bill. The same payout could then leave Wallet −$100 while the monthly-overdue list was empty.

**Change:** under the company finance lock, a monthly bill that would leave active holds insufficiently backed is deferred **in full**. The source Finance debt remains open; no partial Wallet debit or monthly clearing is created. The worker does not mark that company's monthly pass complete while it is deferred. It retries after the hold resolves or enough unreserved funds arrive. Other eligible companies/currencies can continue.

Withdrawal approval/start also recheck the active hold, amount and backing. Already executed/unknown bank outcomes remain subject to truthful payment reconciliation rather than automatic cancellation.

**After example:** Wallet $200 / reserved $200 / Finance bill $100 → Wallet remains $200 / reserved $200, Finance remains $100 pending. Paying the payout leaves Wallet $0. The next successful close debits $100, yielding Wallet −$100 with **$100 correctly attributed monthly overdue**. Cancelling instead releases the hold and lets the bill use available funds. Concurrency tests cover both orderings of close versus payout request.

**Visible:** the bill remains in Finance with a pending-settlement explanation while the withdrawal hold is protected. This is business behaviour, not a configuration toggle.

## 3. Financial-review approval is reachable

**Before:** the completion dialog's initial opening action was disconnected. The Finance page also switched away from Reviews while its count was still loading, hiding reviews and unposted warnings.

**Change:** unposted completed bookings have **Review and post finances** in their action menu. The Finance queue has **Review booking finances**, which opens a dialog without posting money on navigation. The user explicitly loads checks; clean bookings can post, while exceptions show B2B entitlement, recorded and expected FP collections, settlement direction and the reason requirement. The page preserves the selected review tab even when its count is zero or loading.

**After:** an admin can review B2B $100 / expected FP $150 / actual FP $30, see the $70 settlement and approve with a deliberate reason. Closing the dialog does not approve. Hard blockers remain blocked.

**Visible:** new review entry points and amount explanations, correct `bookings.complete` permission, disabled approval until a valid reason, keyboard-accessible dialog and Arabic copy. Review reason codes have human-readable customer-shortfall/overcollection labels. Built-in translation values now participate in the catalog version, so a copy-only deployment invalidates previously cached fallback text. The mobile browser test asserts the real dark theme, Arabic approval labels and Arabic reason text.

## 4. Approval is explicit and tied to reviewed amounts

**Before:** the single-complete route inserted a generic approval reason when the caller provided none. It could approve a shortfall that the worker/bulk service held for review.

**Change:** the route passes the actual optional reason unchanged. API approval requires the reviewed version and a SHA-256 precondition token covering the booking, entitlement, selling/expected amounts and collection/conversion records. The token is an amount-review precondition; normal authentication and permissions still authorize the action.

**After:** posting `{}` returns REVIEW_REQUIRED for the shortfall and leaves financialPostedAt empty. Missing approval preconditions are rejected. If another person changes a collection after the preview, approval is rejected until the admin loads the new amounts. Completion remains idempotent once posted.

**Visible:** a review and reason are required; an outdated preview asks for another review rather than accepting stale amounts.

## 5. Bulk sweep keeps currencies separate

**Before:** company selection added currency face values, such as −100 USD + 200 EUR, and could wrongly skip a company.

**Change:** selection groups by company **and currency**, then uses the regular per-currency eligibility/debt policy and recorded conversion. It never invents a cross-currency net by raw addition.

**After:** the USD credit is evaluated using USD obligations and protections, consistently with the single transfer path. Opposite-sign EUR balances do not corrupt the selection arithmetic. Retrying a bulk request does not add companies whose credit arrived afterward.

**Visible:** consistent bulk results and per-currency skipped reasons.

## 6. Paid-withdrawal balance snapshots include the consumed hold

**Before:** the live payout balance was correct, but the saved snapshot could retain $100 reserved and show −$100 available after a fully reserved $100 payout had been paid.

**Change:** the journal operation records its reservation impact along with total impact. New snapshots are versioned. The read service reconciles older payout displays for the consumed hold and returns that corrected display, labelled as historical reconciliation. Original journal records are not edited. This also fixes historical display calculations that were previously computed but not returned.

**After:** Wallet total $100 / reserved $100 / available $0 → pay $100 → snapshot and live balance both show total $0 / reserved $0 / available $0. Tests confirm that reading a legacy-style snapshot leaves the stored operation unchanged.

**Visible:** transaction balance explanations agree with the completed payout; older corrected displays carry an explanatory note.

## 7. Bank-deducted fees are explicit fee postings

**Before:** a USD $100 withdrawal paid as $90 with a $10 deducted bank fee put the $10 residual into FX_CLEARING even though no currency exchange occurred.

**Change:** the deducted fee posts to FEE_CLEARING in the payout currency. Route fees and remaining currency-conversion variance retain their own recorded context. The actual bank payment remains authoritative, and a deliberate bank fee does not create an underpayment refund.

**After:** Wallet −$100, outside/bank clearing +$90, fee clearing +$10, no unexplained USD FX amount. Existing underpayment and return protections remain in place. Historical journal entries are preserved.

**Visible:** the fee breakdown stays available; accounting reports now classify new bank-deducted fees correctly.

## 8. Missing FX produces a useful partial summary

**Before:** one missing rate prevented the entire monthly summary from loading, even if native debt and USD Wallet were known.

**Change:** the API returns native amounts, Wallet, overdue, known conversions and a list of missing rates. An incomplete combined USD estimate is `null`, displayed as unavailable rather than $0. The zero-due success styling is not used for an unknown estimate. A foreign monthly close still requires its configured general rate.

**After example:** £25 outstanding with no GBP rate and Wallet $200 → the screen shows native GBP debt, an unavailable USD estimate and the valid Wallet value. Correcting FX configuration enables a later settlement; the read screen need not fail meanwhile.

**Visible:** a recoverable FX notice and native balances in both overview and monthly payment terms.

## 9. Completion retries are fair and financial failures are monitored

**Before:** the bounded worker could retry the first 1,000 held reviews forever and never reach a later clean booking. The job wrapper did not include financialFailed in its failure condition.

**Change:** additive booking fields persist attempted and next-attempt times. A pass prioritizes never-attempted/older eligible work, records scheduling before execution and backs off held reviews. New work can proceed on the next pass even when 1,000 old reviews remain. Manual review is not delayed by the automatic retry timer. Financial failures now make the job fail its financial check.

**After:** the actual worker's scheduling test reaches the 1,001st row on its next run rather than visiting the same first 1,000 again. The simulation mocks database/completion boundaries to test scheduling, not throughput; separate integration tests exercise real financial posting. Missing-data completed bookings are counted separately in the UI.

**Visible/configuration:** better unposted counts and operational failure reporting; two new database scheduling columns require the migration.

## 10. Monthly close batches work and validates once at commit

**Before:** 5,001 outstanding sources closed correctly but took about 105 seconds locally. Besides per-source application queries, deferred database checks repeatedly rescanned the same full settlement.

**Change:** ledger bridge writes use bounded batches of at most 500 with the same metadata, sign and booking-ownership validation. Source links are batched. A transaction/settlement validation queue performs the final source, journal, ownership and repayment checks once per settlement at commit, then removes its work row. The queue also handles explicit immediate-constraint mode; later writes enqueue another check. Immutable ledger/source/history guards remain in force.

**After:** the same 5,001-source/$50.01 close took approximately **6–8 seconds**, with **84 measured application database operations** (latest combined run: 8,082 ms). This is roughly a 92–94% local reduction, not a VPS throughput guarantee. Counts and balances are unchanged. A deliberately malformed source causes the whole close to roll back; immediate-constraint mode also rejects an inconsistent subsequent update.

**Visible/configuration:** fewer long waits/financial-lock conflicts at larger month-end volumes. Requires the additive validation-queue migration; no paid infrastructure was introduced.

## 11. Calendar and report attribution are explicit

**Before:** a transaction could belong to October UTC statements but November Cairo Finance without an adequate explanation on the screens.

**Change:** Finance explains its Cairo billing calendar and source-month attribution. Statement headings/preparation explain actual UTC posting dates and exclusive end boundaries. Finance CSV includes both billing-source and actual-posting UTC timestamps, the billing calendar and attribution method.

**After:** the 31 October 2025 22:30 UTC boundary example is traceable: October UTC statement, November Cairo Finance. No issued statement or posting date is silently reinterpreted. The fix deliberately preserves the existing two calendar definitions and explains them, rather than changing historical accounting periods.

**Visible:** explanatory text, UTC headings and extra CSV columns. Integrations consuming CSV should match named columns and account for the appended metadata columns.

## 12. Outstanding debt, credits and unposted work are distinguished

**Before:** “All History” could be read as turnover, and an empty review queue claimed all completed bookings were audited.

**Change:** the monthly amount is labelled **Outstanding Finance for selected period** and explained as remaining debt. Signed Finance credits show separately with eligible and unavailable/reserved amounts. The queue reports pending reviews separately from financially unposted completions and missing data. Its navigation remains available at zero reviews. Loading/failure does not show a false empty-success state; failed reads show an unavailable state with Retry.

**After:** $100,000 of historical settled activity can correctly show $0 outstanding without implying no business occurred. Zero pending review records does not conceal one unposted booking with missing commercial data.

**Visible:** clearer labels, credit breakdown, truthful counts, failure/retry UI and Arabic translations.

## Migration and local application

Forward migration: `packages/database/prisma/migrations/20261110140000_financial_flow_hardening/migration.sql`.

It adds scheduling fields/index and a transient validation-work table/trigger flow. It does not erase bookings, uploaded bytes, journals, statements or existing financial history. It was tested in disposable schemas and applied successfully to the existing **local demo** schema. No VPS deployment was performed. Apply migrations before deploying API code that uses the new fields.

The user-requested automatic expected-collection rule is retained. Completed-tour excess can still credit Wallet, and post-completion actual-amount corrections still reconcile Finance/Wallet with immutable history. Warning settings remain visual warnings; new bookings still use monthly Finance.

## Verification and limitations

- **125 focused integration test cases passed**, zero failures/skips/cancellations, across 19 selected files (123 money/booking cases plus two localization cases). Includes the new financial audit regressions, real authenticated HTTP permission/approval cases, payout/sweep/month-end races, rollback, historical display, statements, collections, monthly close and booking-worker regressions.
- **287 unit tests passed**, zero failures/skips/cancellations.
- **Eight new browser journeys passed** on the production-built app: queue and row review entry points, keyboard approval and dialog accessibility, missing FX, staff sweep restrictions, unposted counts, read failure/retry, Arabic mobile dark mode and UTC explanation. The dialog accessibility check found no serious/critical axe violations in its tested scope.
- The 5,001 unpaid-source close and 8,001 settled-history/export paths pass their separate bounded-volume regressions.
- API/web builds, workspace type checks, lint, localization audit, Prisma schema validation, database connectivity and API proxy-contract audit were run. The final evidence manifest records their outcomes.

**Broader browser qualification:** an additional run of the older `finance-workspaces.spec.mjs` had **10 passing and nine failing tests**, while all eight new hardening journeys passed in that same run (18/27 overall). Failures include expectations for retired Finance labels, old statement columns/preset labels, native-select assertions against custom controls, and case/statement workflow selectors. Several expected labels were already absent from the pre-fix source snapshot; a complete baseline browser rerun was not performed to classify every failure independently. These failures were not hidden, allowed through the integration manifest, or “fixed” by restoring obsolete product behaviour. Their traces and screenshots remain in `browser-complete/`. This result does **not** certify the entire older browser suite or the whole application for launch.

The monthly Finance browser fixture was updated to operate the existing custom period dropdown and assert its visible selected label, preserving its period, warning, repayment and API assertions. **All three monthly browser journeys passed.** Its final result is recorded in `monthly-browser-final/` and the final evidence manifest.

The two localization integration fixtures now finish bounded missing-message import batches rather than assuming a 10,000-message template contains the whole catalog. They still require 100% valid translation coverage before language publication; no publishing requirement was weakened. Both pass with the expanded catalog and new cache-version inputs.

No long-running production endurance test or Hostinger capacity certification was performed. The full clean-snapshot release gate still needs a reviewed commit and production-like infrastructure checks. These limitations do not mean the 12 original implementations were left undone; they limit the broader release-readiness claim.

## Evidence and repeatable checks

Local ignored evidence: `test-results/money-flow-fixes-20261110/`.

Important files include `before.json` and `before/` (696-file source snapshot plus additional targeted copies), `changes.json`, `verification.json`, `all-money-final.log`, `localization-final.log`, `unit.log`, `open-month-volume.json`, `typecheck.log`, `lint.log`, `i18n-check.log`, `schema.log`, `database-check.log`, `api-contracts.log`, `local-migration-result.json`, and browser traces/screenshots under `hardening-browser-localized/`, `browser-complete/` and `monthly-browser-final/`.

Relevant reusable commands, with the pinned Node/pnpm versions:

```text
node scripts/test-finance.mjs
node scripts/test-finance.mjs --browser --hardening
node scripts/test-finance.mjs --browser --monthly
pnpm typecheck
pnpm lint
pnpm i18n:check
pnpm db:validate
node scripts/audit-api-contracts.mjs
```

Financial and browser fixtures create fictional identities and owned disposable `fp_test_*` schemas and clean them up. SMTP points to an invalid local test endpoint, jobs and live FX providers are disabled, and uploaded test files use test-only storage. Existing local business data was not replaced by those fixtures.
