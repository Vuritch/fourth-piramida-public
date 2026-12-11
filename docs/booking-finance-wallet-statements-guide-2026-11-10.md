# Booking, Finance, Wallet and Statements: complete operating guide

Updated after financial hardening: 10 November 2026. This describes the **current local working tree**, including uncommitted changes, rather than only the last Git commit. It describes software behaviour, not statutory accounting or tax advice. See the [fixes and verification report](financial-flow-fixes-2026-11-10.md). The [original audit](booking-money-audit-2026-11-10.md) preserves the pre-fix findings.

## Contents

1. [The four parts and the signs](#1-the-four-parts-and-the-signs)
2. [A complete example](#2-a-complete-example)
3. [Booking creation, approval and pricing](#3-booking-creation-approval-and-pricing)
4. [Collections and automatic completion](#4-collections-and-automatic-completion)
5. [How normal bookings settle](#5-how-normal-bookings-settle)
6. [Corrections after completion](#6-corrections-after-completion)
7. [Booking edits, cancellations and restoration](#7-booking-edits-cancellations-and-restoration)
8. [Finance balances, payments and adjustments](#8-finance-balances-payments-and-adjustments)
9. [Monthly Finance moves to Wallet](#9-monthly-finance-moves-to-wallet)
10. [Wallet funding and deductions](#10-wallet-funding-and-deductions)
11. [Withdrawing money](#11-withdrawing-money)
12. [Recovery cases and restrictions](#12-recovery-cases-and-restrictions)
13. [Foreign currencies and rounding](#13-foreign-currencies-and-rounding)
14. [Statements and disputes](#14-statements-and-disputes)
15. [Permissions, failures and retries](#15-permissions-failures-and-retries)
16. [Scenario and edge-case reference](#16-scenario-and-edge-case-reference)
17. [Daily and monthly operating checklists](#17-daily-and-monthly-operating-checklists)
18. [Deployment, performance and source map](#18-deployment-performance-and-source-map)

## 1. The four parts and the signs

These are related records with different jobs. There is no single balance that replaces all of them.

| Part | What it answers | What it does not prove |
| --- | --- | --- |
| Booking | Who is travelling, what was agreed, approval, service dates, documents, collection instructions | A completed tour is not proof that its finances successfully posted |
| Customer collections | How much the guest paid, to the partner or Fourth Piramida (FP), including refunds and corrections | Guest money held by the partner is not a payment received by FP |
| Finance ledger | What the company owes FP, or what FP owes the company, in each original settlement currency | A Finance credit is not automatically eligible to withdraw |
| Wallet | Posted USD funds, holds, available funds, monthly debits and bank withdrawal activity | A positive total is not necessarily available cash; some can be reserved |
| Statement | A frozen Finance-ledger history for one company, currency and exact period | It is not a second bill, a live Wallet statement, or evidence of an external bank payment |

Finance uses the platform's perspective:

- **+100 USD**: the partner owes FP $100.
- **−100 USD**: FP owes the partner $100 in Finance.
- **0 USD**: that Finance ledger is balanced. It does not mean there was no business or that Wallet has no debt.

Wallet uses the partner's funds perspective:

- **Total** = the sum of posted Wallet movements.
- **Reserved** = active holds, mainly pending withdrawals in the current monthly model.
- **Available** = total − reserved.
- **Negative total** = a posted Wallet deficit. A permitted month-end bill can produce this.

For example, total $200 and reserved $150 means only $50 is available. Releasing a hold changes available funds, but does not create a new deposit. Capturing a hold consumes the reserved funds and posts the corresponding debit.

**Monthly overdue is a breakdown of debt already in Wallet. Do not add it to negative Wallet again.** Likewise, do not add a historical statement closing balance to today's balances. The same obligation may have moved between Finance and Wallet since the statement date.

## 2. A complete example

Assume USD throughout, no fees, no other entries, B2B entitlement $100 and guest selling price $150.

1. The partner submits a booking. Capacity is held; no new monthly-model Wallet funding is captured.
2. An admin confirms it. The confirmed price, rules and exchange-rate context are frozen.
3. The partner collects $150 from the guest. This tells the system the guest paid the partner; it does not mean FP received $150.
4. The tour finishes. Operational completion and financial posting run as separate steps in the background worker.
5. Financial completion posts a **+$100 Finance charge** because FP received no guest money.
6. Until month-end, Finance shows $100 outstanding. Wallet is unchanged.
7. At month-end, the outstanding $100 moves from Finance to Wallet. Finance receives a −$100 clearing movement; Wallet receives a −$100 debit.
8. If Wallet had $40, it becomes −$60. Monthly overdue is $60, which describes the same deficit.
9. A verified $100 net top-up makes Wallet +$40. The first $60 clears monthly overdue; the remaining $40 is available, subject to any holds.
10. A statement prepared before the month-end movement can show a $100 closing Finance debt. A later statement can show the clearing movement. Neither creates another charge.

If FP instead collects the entire $150, the outcome changes: $100 covers B2B and $50 excess is automatically credited to Wallet when finances post. Finance ends at zero for that booking.

## 3. Booking creation, approval and pricing

The normal approval path is:

```text
DRAFT → SUBMITTED → [UNDER_REVIEW] → CONFIRMED
                    ↓
              CHANGES_REQUESTED → RESUBMITTED → CONFIRMED
                    ↘ REJECTED / WITHDRAWN where permitted
```

Completion, cancellation and financial review are separate dimensions. A booking can remain approval-status CONFIRMED while its completion-status is COMPLETED, or have an approved cancellation exception. A badge by itself is not the full state.

During drafting and submission, the application validates booking fields, passengers and age rules, selected product/options, schedule, currency, quotes and availability. Submission obtains capacity through the reservation service. Confirmation requires an existing active capacity hold; it does not silently invent one for an inconsistent booking.

Admin confirmation validates the reviewed booking version and pricing context. Promotions, price rules, extra services and permitted admin adjustments affect the confirmed commercial snapshot. Later catalog changes should not silently reprice confirmed history. Approved commercial revisions can become the effective terms for later calculations.

An admin adjustment to price and an actual guest payment are different things. Reducing B2B does not mean cash was refunded; increasing a guest selling price does not record a collection.

New bookings use monthly Finance. They no longer ask the user to choose Wallet versus account funding, and legacy Wallet-required policy must not block a new monthly booking. Old captured Wallet funding remains recorded and is reconciled against its booking so it is not charged twice.

## 4. Collections and automatic completion

### Recorded collections

A collection identifies the booking, collector, amount, customer currency, payment method, occurrence time and any required reference/receipt. PAYMENT adds to that collector's total. REFUND subtracts from it. Reversing a record appends a compensating record; it does not erase the original.

The system validates currencies, payment-method purpose, required evidence, permitted dates, ownership and net collection balances. It rejects negative collector balances. Collections above the original customer quote are valid Partner earnings.

The confirmation workflow lets a platform user ask the partner to confirm a collection, reversal or correction. Pending requests are not money received. Partner approval writes the underlying collection and, where finances already posted, reconciles the financial effect in the same transaction. Platform users also have an authorized direct-recording path; this bypass is audited. Do not assume every collection is independently partner-confirmed.

### The agreed automatic assumption

For FP collection mode with a positive expected FP amount, completion automatically records the **full expected FP collection** only when:

- there are no collection-history rows for the booking; and
- there is no pending collection-confirmation request.

The record is marked AUTO_COMPLETION and its payment method is not offered as an ordinary manual payment method. This is the business assumption you requested. It is not bank verification or proof that a guest actually paid.

Example: expected FP collection $150, no recorded payments → automatic FP collection $150. This can create $50 Wallet earnings on a $100 B2B booking.

**Any existing collection history suppresses automatic creation**, including partner-collected payments and reversed records. It does not automatically fill a remaining shortfall. Example: expected FP $100, partner payment $50 already recorded → the system does not quietly add $100 for FP. Missing or mismatched actual collection can instead lead to financial review. This conservative rule needs a clear label in the interface.

Correcting an automatic payment to zero does not allow the worker to recreate it later: the original history remains. Missing foreign-currency conversion leaves the money flow for review rather than inventing a rate.

### Operational completion versus financial posting

The scheduled completion worker normally runs every 60 seconds when jobs are enabled. It marks eligible confirmed tours completed after their frozen service end, closes their document workflow, updates retention scheduling and invalidates incompatible pending amendments. Document-related departure cancellation rules run before completion where enabled.

The same worker then tries financially unposted completed bookings. A clean USD example was tested end to end: automatic collection $150, B2B $100, financial posting succeeds and Wallet gets $50. Financial transactions interrupted earlier are eligible to retry.

Tours with missing end times, missing commercial snapshots, conflicting exceptions, unavailable FX or review conditions need attention. The worker persists each attempt and next retry time so held reviews cannot monopolize a pass. Automatic failures retry after at least a minute; review holds wait five minutes between automatic checks. Manual review remains available immediately. Financial failures now fail the job's financial check, and the Finance review screen separately counts completed bookings awaiting posting, including missing snapshot/end-time records. Do not rely only on the green “Completed” badge.

## 5. How normal bookings settle

For an ordinary financially completed booking:

```text
Remaining B2B entitlement = effective confirmed entitlement − cancelled entitlement
Settlement before transfers = remaining B2B entitlement − FP collections in settlement currency
```

Partner-collected guest payments do not reduce this B2B debt, because FP did not receive them. Partial cancellations can also have their own posted fee, so the final company balance includes both remaining service and cancellation movements.

With B2B $100 and selling price $150:

| Guest pays partner | Guest pays FP | Settlement before earnings transfer | Final booking Finance | Wallet earnings |
| ---: | ---: | ---: | ---: | ---: |
| $150 | $0 | +$100 | +$100 | $0 |
| $90 | $60 | +$40 | +$40 | $0 |
| $50 | $100 | $0 | $0 | $0 |
| $0 | $150 | −$50 | $0 | +$50 |

The final row posts the charge and collection credits, then a linked Finance-to-Wallet bridge. The bridge stops the same $50 remaining withdrawable in both places. This is an internal transfer, not a second guest payment.

### Completion review

Hard blockers include a mismatched collection currency, missing FX conversion, missing customer currency and a negative net collection balance.

Collections above the original quoted selling price are additional Partner earnings and settle automatically at tour completion. Fourth Piramida first applies the money it collected to the B2B wholesale amount, then transfers any excess it collected to the Partner Wallet. Money collected by the Partner stays with the Partner. The normal B2B amount due reflects what Fourth Piramida itself collected.

Under the approved policy, valid customer collection shortfalls automatically complete and post immediately (e.g. if FP collected $30 of an expected $150 against a B2B entitlement of $100, the partner ledger automatically records the net $70 balance due without requiring manual review). Single, bulk and automated completion workers all complete valid shortfalls directly. Independent approval with an explicit reason, booking version and review token remains available for manual exception reviews, while genuine hard blockers (such as missing currency conversions or invalid amounts) remain blocked until resolved.

Open **Review booking finances** from the Finance review queue to inspect the booking. **Review and post finances** runs settlement for an unposted completed booking and can immediately post eligible collections. Clean bookings, valid shortfalls and overcollections settle automatically. Review cases show B2B entitlement, actual and expected collections and settlement before transfers. Approving an eligible exception requires an explicit reason, the reviewed booking version and a token bound to the collection and financial terms. Changed amounts or terms require another review. Hard blockers remain blocked.

## 6. Corrections after completion

Use **Correct amount** for an eligible financially posted, completed FP payment. Authorized platform users need the relevant collection permissions and a reason of 10–1,000 characters. A replacement can be zero. Other unresolved financial reviews may need resolving first.

The correction:

1. Locks the company's and booking's financial work.
2. Retains the original collection.
3. Appends its reversal and, unless corrected to zero, a replacement payment.
4. Reuses the original frozen conversion context when applicable.
5. Calculates the difference between the desired financial effect and what was already posted.
6. Appends Finance corrections and reconciles prior Wallet earnings.
7. Commits collections, review, Finance, Wallet and audit together, or rolls them all back.

Repeating the same request with the same details returns the saved result. Reusing its ID for different details is rejected. It does not credit the same earnings twice.

### Example: $150 was assumed, but only $30 was collected

Before: B2B $100; automatic FP payment $150; Finance $0; $50 earnings added to Wallet.

If that $50 is still available, correcting FP payment to $30 removes the $50 earnings and makes Finance **+$70**. An unrelated $1,000 Wallet opening balance remains $1,000; it is not treated as extra tour income. Tests checked both account-funded and historical Wallet-funded cases, original-history immutability, retries, restoring $150, and correcting to zero.

If earnings are reserved or already spent, recovery consumes only funds currently available for that recovery. It preserves active reservations and can open a recovery case for the remainder. Example tested: Wallet has $50 with $40 reserved; correcting the earnings down by $50 consumes $10 available and leaves $40 reserved, with a $40 recovery case. This is different from month-end's current reservation bug.

Restoring a verified collection can credit its earnings again and apply the related credit to its own recovery. Ordinary future top-ups are not silently swept into these correction recovery cases; an authorized recovery application is required. Monthly overdue, by contrast, is automatically allocated against later positive Wallet movements.

### Correction after month-end or after a statement was issued

Closed history is not rewritten. New financial corrections post in an open period. An old statement remains historical; the next statement shows the correction. A reduction of an old billed debt may therefore produce a present Finance credit while the original monthly Wallet debit remains in history. Do not manually delete the old bill or add a second payment to make the screens agree. Review the correction, transfer eligibility and any recovery allocation together.

Legacy earnings that previously offset a different Finance debt can require explicit review before correction. The system should not silently undo someone else's debt allocation.

## 7. Booking edits, cancellations and restoration

### Editing a confirmed booking

Before confirmation, eligible waiting requests have a separate edit path. It validates a fresh preview/version and updates the submitted request and its capacity hold together. It can reallocate dates/counts within the selected tour, preserves retained traveller identity and records notifications/history; it does not silently turn an unconfirmed request into a financially completed booking.

The current partner-editing flow uses reviewed proposed changes and preserves confirmed commercial history until approval. Stale booking versions or quotes must be reviewed again. A pending edit is not an approved new price. Monthly-model increases do not reserve new Wallet cash; historical captured funding remains reconcilable. Declining or withdrawing a proposal must not apply its proposed financial changes.

### Withdrawn or rejected before confirmation

These are not the same as charging a confirmed-tour cancellation fee. Available submission/change-request states can be withdrawn or rejected, releasing the appropriate commitment and retaining lifecycle history. Once confirmed, use the cancellation/correction workflow that reflects the real event.

### Full cancellation

The system quotes the applicable frozen cancellation rule at the relevant service time. Authorized decisions can apply policy, waive, override or reject, with the required review/version and explanation. New no-show actions are disabled: use cancellation for non-attendance. Historical no-show records remain readable.

For a full cancellation, Finance posts the approved cancellation charge, applies actual FP collections to it and records any excess as a Finance credit. Ordinary cancelled-booking excess is not the normal completed-tour automatic Wallet-earnings path.

Example: cancellation fee $20 and FP holds $50 → +$20 charge and −$50 collection effect, leaving a $30 Finance credit. This does not automatically refund the guest $30. Record the real refund and its financial reconciliation separately.

Consumed extra services can establish a minimum retained charge. A fee decision cannot quietly refund a consumed service below that floor; an exceptional adjustment needs the appropriate audited route.

Automatic departure/document cancellations can commit operationally first and defer financial posting for the retry worker. They are not financially finished merely because cancellation is visible.

### Partial cancellation

Select the actual travellers and, for managed extras, the extra-service quantities. The system tracks affected entitlement, remaining passengers, capacity, document ordinals and party revisions. It keeps a separate charge for the approved cancellation fee.

Example: two guests have B2B $50 each. One is cancelled with a $10 fee. Remaining service entitlement is $50; the company ultimately owes $50 service + $10 cancellation = $60 before FP collections and funding reconciliation.

For FP collection mode the expected collection for remaining guests must be reviewed. A suggested amount may be calculated from frozen passenger economics; managed extras can require independent review rather than a simple percentage reduction. An expected-collection edit is not an actual refund.

### Fee revisions and restoring travellers

Cancellation revisions append reversing/replacement financial movements rather than deleting earlier charges. They validate selected travellers, remaining cancelled allocations, consumed services, booking versions, request IDs and capacity.

The owner status-correction flow can handle cases the normal cancellation form no longer allows, including a wrongly completed/cancelled booking. Restoring a future tour targets CONFIRMED; restoring an ended tour targets COMPLETED. The flow can require current documents, explicit waivers, extra-service selections, capacity and a reviewed quote. Expired restoration requests must be reviewed again. Historical bytes already purged are not magically restored by changing status.

Restoration or status correction can rebuild a new financial settlement generation, including compensation of previous postings. It is a sensitive financial action, not a cosmetic badge edit. Review the preview and final Finance/Wallet changes.

## 8. Finance balances, payments and adjustments

### Ledger versus outstanding summary

The ledger is the immutable signed movement history. The monthly summary uses the outstanding-debt projection after relevant credits/allocations. They answer different questions.

“All History” is a period selection for **Outstanding Finance for selected period**, not gross historical sales or all cash received. A company can have $100,000 of historical activity and show $0 outstanding after settlement. Negative Finance credit is displayed separately, including eligible and unavailable/reserved amounts. An empty review queue does not claim every booking is financially posted; review-read failures show unavailable with Retry.

Activity filters use the finance posting calendar. Month-end clearing can be attributed to its source billing month in Finance history even though the clearing entry itself posted later. Statements use raw posting timestamps, explained below.

### Partner payments

In the current monthly model, an authorized recorded partner PAYMENT credits Wallet, even when initiated through the Finance workspace. Its bank evidence and receipt must not be credited again through top-up approval. Wallet funds cover monthly debt through month-end and repayment allocation; they are not an extra negative Finance entry for the same deposit.

New Finance proof submission is retired. Existing pending proof requests are preserved as imported payments requiring Wallet verification. Uploading or submitting a receipt alone does not credit spendable money.

Direct partner PAYOUT recording is blocked when Wallet is installed. Use the withdrawal workflow so funds are reserved and the actual bank outcome is recorded.

### Manual adjustments and reversals

An authorized Finance adjustment appends a positive debt or negative credit with a reason and request identity. A negative manual adjustment is not automatically verified cash or withdrawable credit.

A reversal must negate the original entry exactly and preserve company, currency and booking ownership. A reversed entry cannot be reversed repeatedly under a new request to create money. Corrections post now rather than backdating into closed periods. Credits consumed by a normal transfer/payout have allocation guards and require recovery rather than a casual reversal.

### Moving Finance credit into Wallet

The regular transfer flow checks verified, unreserved credit; related booking posting/review; open disputes; same-currency debt; available source allocation; FX; and outgoing restrictions. It allocates each consumed source and posts a Finance bridge, so the money is not available twice.

The credit sweep now uses the regular transfer's eligibility, outgoing restrictions, source allocations and Finance bridge. It requires Wallet-transfer permission and an idempotent request ID. Unverified, reserved, disputed and unposted-booking credits remain unavailable. Bulk selection keeps companies and currencies separate; it never adds unlike currency face values. A retried request reuses its saved result/selection rather than sweeping newly arrived credit. The result reports transferred amounts and skipped/restricted accounts.

## 9. Monthly Finance moves to Wallet

### Calendar and meaning

Billing month follows **financial postedAt in Africa/Cairo**, not the tour's service month or the browser's timezone. A tour ending 31 October but financially posted on 1 November belongs to November Finance. A month closes only after the whole Cairo calendar month ends.

For each company, month and original currency, the close:

1. Locks the company's finances and checks whether that month/currency already closed.
2. Calculates outstanding recognized source debt after applicable credits.
3. Freezes the configured general FX version, using 1 for USD.
4. Debits the full converted USD bill from Wallet.
5. Writes linked negative Finance clearing entries against the original sources.
6. Stores the monthly settlement and the portion uncovered by posted Wallet funds.

The operation, source allocations, Finance clearing and monthly snapshot commit together. Concurrent retries cannot bill the same company/month/currency twice. There is no external bank transfer in this step.

### Insufficient funds and repayment

Example: outstanding Finance $500, Wallet $200 → Finance cleared for those sources, Wallet **−$300**, overdue **$300**. The overdue is not another $300 charge.

- Net top-up $100 → Wallet −$200, overdue $200.
- Another net top-up $250 → Wallet +$50, overdue $0.

Repayments are allocated to the oldest unpaid monthly settlement first. This allocation does not debit Wallet again. Reversing a funding movement can restore the monthly debt it covered, including later month coverage funded by a prior surplus.

Foreign-currency overdue retains its original bill and frozen rate; the remaining original-currency display is proportional to remaining USD and may involve cent rounding. The recorded USD obligation is authoritative for Wallet.

### Important operational exceptions

- Missing general FX must be configured before a foreign-currency close can proceed. Never use a made-up rate to hide the failure.
- Legacy recovery debt and an existing unexplained negative Wallet can require reconciliation before initial monthly cutover.
- Historical uncaptured booking holds can be released during cutover; already captured funding is preserved.
- Warning settings do not change accounting. A negative-Wallet warning is an optional visual warning, not a promise that booking creation is blocked.
- The worker checkpoints a company after a successful run for the current month. Exceptional imports/backfills need explicit operational handling rather than assuming a later backdated entry will be noticed immediately.
- **Withdrawal priority:** if the monthly debit would leave insufficient funds backing existing holds, the entire bill stays outstanding in Finance with a pending-settlement notice. No partial bill or Wallet debit is posted. The worker retries after holds are paid/cancelled/resolved, or sufficient unreserved funds are added. Its current-month checkpoint is not marked complete while the bill is deferred. Other company/currency settlements can continue.

## 10. Wallet funding and deductions

### Offline top-up

```text
Published receiving instructions → real payment outside the app → receipt submitted
→ PENDING_REVIEW → APPROVED / REJECTED / WITHDRAWN
```

The app records and verifies offline money. It does not itself move money through a bank merely because the user presses Submit.

Receiving instructions are versioned. A user submitting against changed instructions must explicitly acknowledge having already paid using the previous instructions. A pending deposit has no Wallet balance effect.

Admin approval records verified gross receipt, incoming fee, net amount and FX. Zero fees require explicit confirmation. Foreign FX overrides need an explanation/source. A preview can bind the approval calculation; changed terms or expired quotes require another review.

Example: bank receives EUR 100, fee EUR 2, rate 2 EUR per USD → net EUR 98 → **$49 Wallet credit**. Later rate changes do not revalue this historical credit.

Reference and receipt-fingerprint checks identify duplicate evidence across top-up and direct-credit paths. Separate payments with coincidentally matching evidence need the reviewed verification flow. One real bank payment must not be credited through both Finance and Wallet.

Approved top-up reversal posts opposite journal movements. It can make Wallet negative and restores covered monthly overdue appropriately. This is different from the available-only recovery cases used for certain earnings/allocated-credit corrections.

### Admin direct credits and partner-confirmed deductions

Admin funding/adjustment actions require their configured permissions, authorization confirmation, evidence/reference and reason. A direct credit affects Wallet; it is not an arbitrary edit of the balance field.

A deduction request waits for partner confirmation. Pending does not debit money. Approval checks current available USD and posts the debit; decline records its reason without taking money. A stale request cannot assume the balance is still sufficient. This is a different workflow from a bank withdrawal and its payment-attempt owner.

### Proof files

Wallet proofs use private, authorized receipt storage and file-signature validation. The Wallet receipt service accepts **PDF, JPEG and PNG up to 5 MB**. Receipts are claimed once for their intended purpose while still eligible. Configure persistent private storage and the encryption key before deployment. Bank details are encrypted and ordinary reads are masked. Back up uploaded file bytes alongside the database.

## 11. Withdrawing money

### Setup and quote

The company needs a verified destination supporting the payout currency and an active route for source/payout currencies and fees. Destination details are versioned and encrypted. Editing bank details requires review of the new revision. Safety revocation is stronger than an ordinary edit; it blocks unsafe use and sends processing attempts into reconciliation where appropriate.

Wallet-funded withdrawals use USD available funds. Finance-funded withdrawals use eligible original-currency credit and reserve its ledger allocations. A quote freezes source amount, route/fees, destination revision and FX for a limited lifetime (five minutes). Requesting against it rechecks the relevant conditions.

### Lifecycle

```text
PENDING_REVIEW → APPROVED → PROCESSING → PAID
       ↓             ↓          ↓
 CANCELLED/REJECTED       RECONCILIATION_REQUIRED
                              ↙           ↘
                   verified PAID       verified FAILED
```

Only permitted pre-processing states can be cancelled/rejected. Processing must not simply be cancelled because a bank outcome is unknown; funds remain protected until evidence establishes what happened. A payment-attempt owner controls the verified outcome. Handoff changes ownership with an audit trail. Revised terms can require partner confirmation before proceeding.

Requesting $100 from a $150 Wallet reserves $100: total $150, reserved $100, available $50. Paying the agreed $100 leaves total $50, reserved $0, available $50. The saved operation snapshot includes the consumed hold and agrees with the live balance. Approval/start recheck hold backing. Legacy payout snapshots receive a labelled display reconciliation; their original journal is retained. An already executed bank payment must still be recorded truthfully if later evidence shows a funding deficit.

### Fees and actual paid amount

Route fees are part of the accepted quote. For a $100 source amount, $2 fixed fee and 1% fee, source fees are $3; payout is $97 before foreign conversion. The source charge remains $100.

Payment finalization needs a receipt, bank reference, actual date, amount and currency. Different actual payment needs explicit variance handling. A confirmed deducted bank fee can explain a lower actual receipt without creating a shortfall refund.

- Agreed $100, actual $90, no deducted fee: verified underpayment can restore $10 source value.
- Agreed $100, actual $90, declared deducted bank fee $10: no $10 restoration, because the fee explains it.
- Actual above agreed: requires the API's overpayment approval flag. The current version does not model a distinct second approving person; use operational discipline and consider a separate approval record.

A declared bank-deducted fee is now explicitly posted to FEE_CLEARING in the payout currency. It is distinct from route fees and any remaining FX variance. For the USD $100 → $90 example with a $10 bank fee and no route fee, postings are Wallet −$100, bank/outside clearing +$90 and fee clearing +$10, with no unexplained FX amount. Historical journals are not overwritten.

### Failed payment and bank returns

A verified failure with no money paid releases eligible holds/allocations. Unknown does not. Once PAID, use the bank-return workflow for an actual returned payment, not a pre-payment cancellation.

Returns need their own proof/reference and are limited by the actual paid/returned history. Partial returns are supported without deleting the original payout. Conversion follows the frozen original terms; later rates do not create a windfall. Company-funded bank overpayment does not entitle the partner to an extra credit when returned. Original route fees are not automatically refunded just because a bank return happens.

## 12. Recovery cases and restrictions

Recovery means a prior credit/funding effect needs compensation. It is not the same as paying monthly overdue.

Some corrections recover only available Wallet cash, preserve holds and create an open recovery for the uncovered amount, with linked Finance recovery debt where applicable. An open recovery blocks ordinary outgoing funds until resolved. Recovery application needs a valid amount, current case version and available unreserved funds; it posts compensation and reduces the case. It does not modify the original transaction.

Monthly-overdue repayment is automatic allocation against positive Wallet movements. Legacy/earnings recovery application is explicit, except for eligible restored credits from the same correction. If Wallet is topped up but still restricted, check open recoveries rather than assuming the payment disappeared.

Do not count a recovery-case amount twice with its linked Finance debt. Read the linked entry and the case's outstanding amount, not just the case's initial amount.

## 13. Foreign currencies and rounding

The system stores monetary movement values to two decimal places and uses integer minor units for core arithmetic. Do not treat binary JavaScript decimal approximations as the accounting amount.

Rates are **units of foreign currency per USD**:

```text
USD = foreign amount ÷ unitsPerUsd
Example: 100 EUR ÷ 2 EUR/USD = 50 USD
```

There are distinct rate contexts:

| Context | Purpose |
| --- | --- |
| Confirmed commercial snapshot/revision | Booking settlement entitlement and its confirmed economics |
| Frozen collection conversion | Actual customer-currency receipt applied to booking settlement currency |
| Current general commercial FX | Current summary estimate and new monthly close conversion |
| Wallet funding approval | Net deposit's historical credited USD |
| Accepted payout terms | Payout and eligible return conversion |
| Prior earnings transfer rate | Reconciliation of already transferred tour earnings |

They can legitimately differ. Current-month USD summaries can change when general FX changes; an already closed month's USD bill stays frozen. Rounding can differ between converting a combined total and converting individual cents; use the operation's stored rounded result and source breakdown.

Never add 100 USD and 200 EUR as “300 money.” Bulk sweeping now selects by company and currency and applies the same per-currency debt policy as a regular transfer. Missing conversion is a recoverable configuration/review condition. The summary retains native debt, Wallet and overdue values, marks the combined USD estimate unavailable and lists missing rates. It never substitutes $0 for an unknown estimate. A foreign-currency close still requires its configured rate.

## 14. Statements and disputes

### Preparing and issuing a statement

Prepare chooses one active company, one configured currency and a completed UTC interval of no more than 366 days. Start is inclusive and end is exclusive. A statement's end at 1 November 00:00 UTC includes October timestamps before that instant.

It freezes opening balance, included ledger movements, closing balance and booking context. It permits at most 10,000 included movements; choose a shorter interval for larger accounts. Non-voided overlapping periods in the same company/currency are rejected, including a still-prepared statement. Different currencies remain separate statements.

```text
PREPARED → AWAITING_PARTNER_REVIEW → CLOSED (partner accepts)
   ↓                 ↓
 VOIDED           DISPUTED → RESOLVED → CLOSED (partner accepts)
```

Prepared statements can be voided. Issued history cannot be casually voided, edited or regenerated. Issuance validates the snapshot against the ledger; if it became stale during preparation, void and prepare again. Issuing also closes prior posting history through its period end against backdated financial entries. Later corrections must use an open period.

Acceptance closes the review workflow. **It does not charge Wallet, credit Finance, mark a bank payment received or settle a debt by itself.** Likewise, disputing a statement does not automatically reverse its ledger lines.

### Why the statement and today's screen can differ

An October statement might close at +$500. In November, monthly transfer clears Finance and debits Wallet $500. Today's Finance can be zero while that October statement correctly remains +$500. It is historical evidence of what was posted then.

Statement lines use raw posting timestamps in UTC. Finance month uses Cairo and its activity can attribute a month-end clearing to the original billing month. A tested entry at **31 October 2025 22:30 UTC** is **1 November in Cairo**: it appears in an October UTC statement and November monthly Finance. Statement headings/preparation and Finance now explain this difference. Finance CSV includes the original billing-source timestamp, actual posting timestamp, Cairo billing calendar and attribution method, so the difference is traceable. Historical statement boundaries remain unchanged.

A Finance statement does not include every Wallet top-up or bank payout, because many of those use Wallet journal postings without being Finance ledger entries. Use Wallet activity for funds movement and Finance statements for commercial ledger history.

### Statement reconciliation

The special reconcile action handles an issued statement whose stored closing total does not equal its own frozen opening plus lines. It appends a reconciliation annotation and corrected display value, preserves the original, and does not rewrite cash or create a payment. It is not the right operation for an ordinary present-day difference between a historical statement and a current balance.

### Disputes

Disputes can point to a booking, collection, payment, payout, adjustment, statement or statement line. Company ownership, subject/reason, attachment visibility and actions are checked. Admin review/assignment/request-for-information/resolution and permitted reopening retain an event history.

Linking a correction and resolving a case are workflow actions. A case status change does not itself post the required accounting correction. Record the approved financial correction through the correct money service and link it as evidence.

The normal Finance-credit eligibility query blocks withdrawal/transfer while the company has an unresolved dispute; this is company-wide, not just the disputed line. Statement DISPUTED status and a separate Dispute record are distinct records: do not assume one automatically creates the other or freezes every Wallet action. The current sweep also bypasses the normal dispute eligibility check.

## 15. Permissions, failures and retries

Owners and explicitly permitted staff have different capabilities. Access middleware, company ownership, staff booking scope and endpoint permissions apply; hiding a button alone is not authorization. Important groups include bookings.view/create/approve/complete/correct/cancel, collections.view/record/reverse, finance.view/record/adjust/reverse, wallet.view/topup/approve/payout/release, and statements.view/prepare/issue/respond/resolve/export. Sensitive owner-only corrections are more restricted than routine staff booking work. Sweeping requires wallet.payout, matching regular transfer capability. Finance-record access alone cannot move Wallet funds. Financial exception approval requires bookings.complete.

An assigned-bookings staff member must not gain company-wide Finance access implicitly. Partner company scope comes from the authenticated account. Private file/download endpoints need the same ownership and role checks as records. Tests covered cross-company Wallet records/proofs, staff access and suspended-company failure paths. This is targeted evidence, not a claim that every endpoint combination is formally proven.

Money services use transaction locks, version checks and request/business keys. Wallet operations balance their postings per currency, and immutable journal/ledger/statement guards protect history. Some transactions retry serialization/deadlock conflicts a bounded number of times. A browser should not blindly retry a financial action with a fresh request ID after an uncertain response: first reload the outcome or retry the identical operation with its original request identity where supported.

Examples:

- Two admins approve the same deposit: only one credit should commit; the identical retry returns its result.
- Two withdrawals compete for $100: both cannot reserve the same $100 through the regular reserve path.
- Balance changed after a quote: requesting/approving must recheck current funds, terms and versions.
- Audit/posting fails inside a transaction: prior balance and record status must remain unchanged.
- If receipt storage fails, show a recoverable error and leave the upload and financial approval incomplete.
- Bank outcome unknown: reconcile evidence; do not free the hold and initiate a second bank payment.
- Closed period: post a present correcting movement rather than rewriting/backdating history.
- Notification dismissed: this does not constitute financial approval or movement.

## 16. Scenario and edge-case reference

| Situation | Current result or required action |
| --- | --- |
| Guest pays partner only | FP still has its B2B receivable; guest payment is not an FP bank deposit |
| FP collects less than B2B | Remaining entitlement becomes positive Finance debt after valid posting |
| FP collects exactly B2B | Booking Finance settles at zero before unrelated fees/adjustments |
| FP collects above B2B within selling cap | Excess transfers to Wallet on clean normal completion |
| Combined customer receipts exceed selling price | Settle automatically. Fourth Piramida transfers the portion of its collections above the B2B wholesale amount to the Partner Wallet. |
| No manual records, positive expected FP amount | Auto-record expected amount at completion under the agreed assumption |
| Any manual or reversed history exists | No automatic shortfall fill; use real collection/review workflow |
| Pending collection confirmation | Not yet a receipt; suppresses automatic collection creation |
| Actual FP payment later corrected to zero | Reverse original and reconcile; do not recreate an assumed payment |
| Currency conversion unavailable | Review/FX setup; do not silently guess a conversion |
| Tour confirmed but has no service end | Automatic completion cannot safely decide when it ended |
| Operationally completed, financially held | No assumption that B2B charge/earnings posted; resolve review |
| Partial guest cancellation | Fee plus remaining service entitlement; review expected collection and extras |
| Cancelled guest has consumed extra | Retained-charge floor; exceptional refund needs audited adjustment |
| Restore selected guests | Revalidate allocations, capacity, documents, fees, expected collection and quote |
| Correct after issued statement | Present correcting entries; old statement stays frozen |
| Month-end bill exceeds Wallet | Negative Wallet with monthly-overdue attribution; no duplicate debt |
| Top-up exceeds monthly overdue | Oldest overdue clears; surplus remains Wallet funds |
| Supporting top-up reversed | Opposite journal; restore covered overdue as applicable |
| Earnings credit corrected while held/spent | Preserve reservations and recover available funds; remaining recovery case |
| Top-up exists but outgoing remains blocked | Check recovery case, account/company status and destination restrictions |
| Finance credit is unverified, held or disputed | Regular transfer, sweep and withdrawal remain ineligible under the common checks |
| Withdrawal bank outcome unknown | Reconciliation state, retain protection; payment owner records evidence |
| Actual paid lower without explained fee | Explicit variance; restore eligible source shortfall |
| Actual paid lower by verified deducted fee | Fee explains difference; no shortfall restoration for that fee |
| Bank returns only part of a payment | Record actual partial return; cumulative return caps still apply |
| Partner accepts/disputes statement | Review workflow only; no money movement by acceptance/dispute itself |
| Two currencies have opposite signs | Keep them separate; convert explicitly rather than sum face values |
| Optional negative-Wallet warning disabled | Same accounting; the visual warning is disabled |
| History grows large | Server pagination/export exists; monitor outstanding-source close and review backlog limits |

## 17. Daily and monthly operating checklists

### Daily admin review

1. Review confirmed tours lacking a frozen end time or commercial snapshot.
2. Compare operationally completed bookings with financialPostedAt/review status.
3. Verify pending deposits against real bank evidence, fees and duplication warnings.
4. Review pending collection confirmations, unexpected assumptions and actual corrections.
5. Check open recovery cases and held payout funds before approving outgoing money.
6. Reconcile PROCESSING/UNKNOWN payouts with the payment owner and bank evidence.
7. Resolve disputes with a linked financial correction where money is affected.

### Month-end

1. Resolve FX configuration and unposted booking reviews before judging the month complete.
2. Review pending withdrawals. A bill that would consume their backing stays visible in Finance until the hold resolves or more unreserved funds arrive.
3. Confirm the completion and monthly jobs are enabled and finishing successfully.
4. Inspect pendingClose, monthly-settlement records, Wallet movements and overdue together.
5. Do not enter a manual duplicate debit because a job appears delayed.
6. Prepare statements using the intended timezone and exact boundaries; verify before issue.
7. Reconcile bank receipts/payouts with Wallet journal activity, separately from Finance statement totals.

### Partner explanation

Tell the partner: “Finance shows this month's recognized commercial obligations. After month-end they move into Wallet. Overdue explains the unpaid part already included there. Your available funds exclude withdrawal holds. A statement is the agreed historical Finance record, not another bill.”

## 18. Deployment, performance and source map

Apply additive migrations before deploying code that depends on them. Deploy against a fresh production database if starting from zero; do not reuse fictional seed balances as production opening funds. Keep production and disposable test connections distinct.

Enable one properly coordinated set of background jobs and monitor their durable outcomes. The implementation uses job coordination; multiple app processes must not turn an unknown bank outcome into a second payment. Back up PostgreSQL, private uploaded receipts, encryption keys and persistent storage configuration. Test restoration. Keep keys outside Git and retain access to the key used for historical bank details/files.

No new paid service is necessary to fix the audit findings. They are application logic, query, workflow and monitoring changes. A VPS can host the database, private files and app, but its actual capacity requires deployment load testing and disk monitoring; a local test does not prove a number of concurrent users on a 2-vCPU server.

Existing safeguards include server paging, scoped cursors, a durable due projection, stable streaming CSV export and periodic/event refresh. The focused volume test processed 8,001 historical entries, returned the complete CSV in batches of at most 500, and kept a warm summary from replaying settled history. Monthly close now batches up to 500 validated source/bridge entries and validates final settlement consistency once per settlement/transaction. Closing 5,001 unpaid sources improved from about 105 seconds to about 6–8 seconds locally, with 84 measured application database operations and unchanged $50.01 accounting. Production-like VPS measurement is still required for a real capacity claim.

Primary implementation sources:

| Topic | Repository source |
| --- | --- |
| Drafts, approval and confirmed pricing | `apps/api/src/modules/bookings/booking-lifecycle.service.ts`, `booking-draft.service.ts`, commercial snapshot/revision helpers |
| Operational worker | `apps/api/src/modules/bookings/booking-operational-completion.service.ts`, `apps/api/src/operational-jobs.ts` |
| Automatic collections | `apps/api/src/modules/finance/automatic-collection.ts` |
| Completion and collection correction | `apps/api/src/modules/finance/booking-completion.service.ts`, `customer-collection.service.ts`, `collection-confirmation.service.ts` |
| Cancellation and restoration | `apps/api/src/modules/bookings/booking-exception-workflow.service.ts`, `booking-cancellation-revision.service.ts`, `booking-status-correction.service.ts` |
| Ledger and outstanding projection | `apps/api/src/modules/finance/ledger-posting.ts`, `partner-ledger.service.ts`, `partner-payment-terms.service.ts` |
| Monthly close and repayment | `apps/api/src/modules/finance/monthly-finance.service.ts`, `monthly-repayments.ts` |
| Wallet operations and earnings | `apps/api/src/modules/wallet/wallet-core.ts`, `booking-earnings.ts`, `wallet-booking.ts` |
| Funding, transfers, withdrawals, recoveries | `apps/api/src/modules/wallet/wallet-funding.ts`, `wallet-finance.ts`, `wallet-payout.ts` |
| Partner payment evidence | `apps/api/src/modules/finance/partner-money-transfer.service.ts` and bank-evidence helpers |
| Statements and disputes | `apps/api/src/modules/finance/partner-statement.service.ts`, `dispute.service.ts` |
| Calendar and permissions | `packages/access/src/finance-period.ts`, `policy.ts`, API access context/middleware |
| Displayed workflows | `apps/web/components/booking-table.tsx`, `booking-collection-panel.tsx`, `finance-workspace.tsx`, `wallet-workspace.tsx`, `statement-workspace.tsx`, `monthly-finance-panel.tsx` |
| Database integrity | Immutable ledger, Wallet, closed-statement-period, statement-reconciliation and monthly-finance migrations |

The original audit remains the pre-fix evidence. The companion fixes report records the implemented changes, validation and deployment requirements.
