# Monthly Finance and Wallet changes

## Visible changes

- `/partners` → **Onboard New Partner** now contains **Apply Negative Wallet Warning**, initially off. Its value is saved with the draft and preserved during activation. The partner edit form exposes the same setting. Activation no longer offers prepaid Wallet versus monthly Finance billing.
- Booking forms no longer offer a payment source. A persistent notice above the scrolling form warns enabled partners whose posted Wallet balance is negative. The same notice appears on the catalog, Finance, and Wallet. The accent respects reduced-motion settings; the text remains stationary.
- Admin booking rows display larger partner names. Active warnings add red styling and an icon. The batch status endpoint returns warning booleans, not financial amounts.
- The large Finance overview defaults to **Current Month (month/year)**. Its adjacent selector supports Current Month, Previous Month, Specific Month, Custom Date Range, and All History. The activity selector uses the same state. A selected-period CSV export uses the same server-side period.
- The navigation Wallet badge and popup show the actual negative balance instead of clamping it to zero.
- Payment Terms always shows **Due for {current month}**. A second **Overdue** card appears only while previous months remain unpaid. It disappears after repayment. The breakdown retains the original month and currency alongside USD.
- Finance's Submit Payment Proof buttons and Payment Proofs tab are removed. Existing pending requests are reviewable under **Imported payments awaiting Wallet verification** in Wallet. Historical requests and receipts are retained.
- Due in 7 Days, Per-Tour Completion, Open Due Line Items, and Tour Month are removed from Payment Terms. Monthly settlement history retains a Due Month column.

## Accounting behavior

All partners use the same accounting rules, regardless of the warning setting. New bookings, pending edits, and amendment increases do not reserve Wallet cash. Previously captured funding remains linked to its original booking and is reconciled without charging it twice.

The billing month follows the financial posting date in `Africa/Cairo`, rather than the tour date or browser timezone. A close becomes eligible after the entire last calendar day has ended. Date ranges include the selected end date.

For each partner, original currency, and finished month, the close:

1. Locks the partner's finances using the existing transaction lock.
2. Calculates the outstanding recognized source entries after payments and credits.
3. Freezes the confirmed general FX rate and its version; USD uses 1.
4. Posts the full USD Wallet debit, including an overdraft when necessary.
5. Posts linked negative Finance transfer entries for the original sources.
6. Stores the uncovered portion as month-attributed Wallet overdue.
7. Commits the operation, sources, and monthly snapshot together.

The transfer clears that month's Finance obligation. It is labeled **Transferred to Wallet**, not an external cash payment. Overdue is a breakdown of the existing Wallet obligation; it is never a second receivable or debit.

Example: a $500 bill with $200 in Wallet transfers $500. Finance becomes $0; Wallet becomes −$300; that month's overdue is $300. Next month's current Finance starts at $0. An approved $100 deposit changes Wallet to −$200 and reduces that same overdue to $200.

Posted Wallet credits repay the oldest monthly debt first. A pending deposit has no effect. Explicit historical allocations remain preserved. Repayment creates allocation evidence only, without another Wallet movement or Finance payment.

Credit reversals restore affected repayment allocations. When a payment's surplus also funded a later bill, reversal restores the later month's coverage as well. Excess repayments remain in Wallet. Original currencies and frozen conversions are retained; historical settlements are not repriced when general rates change.

Late corrections use an open financial period and link to the original records. Database guards reject posting into a closed monthly period. Existing statements and immutable journals remain preserved.

## Backend and interfaces

The additive migration `20261109100000_monthly_wallet_finance` adds:

- `partner_companies.negative_wallet_warning_enabled`, default false.
- The `MONTHLY_WALLET_TRANSFER` ledger type.
- `monthly_finance_cutovers`, recording each partner's transition and processing checkpoint.
- `monthly_finance_settlements`, unique by partner, currency, and billing month.
- `monthly_finance_sources`, linking original charges to clearing entries.
- `monthly_finance_repayments`, immutable repayment/reversal allocation evidence.

Database checks reconcile monthly amounts to source entries, Wallet postings, and repayment allocations. They enforce ownership and immutable snapshots. Historical reservations remain recorded; creating or increasing a reservation still requires sufficient available cash.

New authenticated routes are:

| Route | Purpose |
|---|---|
| `GET /api/platform/finance/partners/:partnerId/monthly-summary` | Selected-period summary, current-month due, overdue breakdown, monthly history |
| `GET /api/partner/bookings/monthly-summary` | Same information scoped to the signed-in partner |
| `GET /api/platform/finance/partners/:partnerId/monthly-export` | Selected-period CSV |
| `GET /api/partner/bookings/monthly-export` | Partner-scoped selected-period CSV |
| `GET /api/platform/finance/partners/:partnerId/monthly-cutover-preview` | Read-only reconciliation information |
| `GET /api/platform/bookings/partner-wallet-warnings?ids=...` | Bounded batch of warning booleans for Admin Bookings |

Period parameters are `period=THIS_MONTH|PREVIOUS_MONTH|MONTH|CUSTOM|ALL`, with `month=YYYY-MM` or inclusive `from=YYYY-MM-DD&to=YYYY-MM-DD` as appropriate. Existing ledger, transfer, and Wallet activity paging also accepts these filters. Filtering occurs before counts and pagination. Monthly clearing entries inherit their source's period for Finance history.

Finance summary reads require Finance access; CSV reads require Finance export access. The booking-warning endpoint remains restricted to the platform workspace. Partner routes derive the company from the authenticated session.

New Finance proof submissions return `410 FINANCE_PROOFS_RETIRED`. Existing proofs remain readable. Approving an imported proof uses its stable request identity, verifies the original evidence, credits Wallet once, and reduces overdue through the normal allocation hook. Reversals release the corresponding bank-evidence allocation.

## General FX editing

The existing exchange-rate settings now include **General settlement FX rates**. The admin enters a currency-units-per-USD rate and a reason, reviews the old and new rate, then confirms. The server requires confirmation and checks the previous rate identity to reject stale edits. Each confirmed change is versioned and audited.

Monthly Finance uses the effective confirmed general rate when settlement posts. A missing rate leaves the affected settlement pending; it does not mark the month paid or silently choose zero. Updating the rate permits a retry. Previously posted settlements retain their frozen rate and original currency.

Finance also shows an explicit pending-settlement notice with the previous months' original-currency amounts while a close awaits rates or reconciliation.

## Worker and rollout

The existing operational worker runs the `monthly_finance` job every minute and at startup. Completed partners are skipped until the next calendar month. Failed partners/currencies remain retryable. Monthly uniqueness and partner financial locks prevent duplicate debits across workers and retries. Job state and error information use the existing operational monitoring.

Deployment order:

1. Stop the application worker during the transition.
2. Apply the additive migration and build the updated application.
3. Run the read-only cutover report:
   `pnpm --filter @fourth-piramida/api exec tsx src/scripts/monthly-finance-cutover.ts --output=monthly-cutover-report.json`
4. Review older Finance, captured funding, pending holds/proofs, and existing recovery cases. An existing negative Wallet balance or unresolved recovery requires reconciliation before converting older Finance; the system does not guess its origin or debit it again.
5. Apply reconciled transitions using the same CLI with `--apply`, optionally `--partner=<uuid>`, or start the operational worker. The current month stays open until its normal close; older outstanding months transfer once.
6. Check `monthly_finance` job state and Wallet integrity diagnostics.

This implementation's verification uses disposable `fp_test_*` schemas. It does not require resetting, reseeding, or rewriting the application's historical database.

## Verification commands

- `pnpm lint`
- `pnpm --filter @fourth-piramida/web typecheck`
- `pnpm --filter @fourth-piramida/api build`
- `pnpm --filter @fourth-piramida/api test:unit src/modules/finance/finance-period.test.ts src/modules/finance/booking-settlement.test.ts src/modules/wallet/wallet-math.test.ts`
- `node scripts/local-test.mjs --integration src/modules/finance/monthly-finance.integration.test.ts`
- `pnpm test:finance`
- `node scripts/test-finance.mjs --browser --monthly`

The new integration coverage includes partial repayments, multiple months, concurrent closes, frozen FX, missing rates, imported proofs, negative-Wallet booking submission, period filtering before pagination, immutable snapshots, and surplus-payment reversal. Browser coverage checks the real Finance/Wallet screens, Create Partner toggle, warning clearance, admin name highlighting, period exports, and FX confirmation.
