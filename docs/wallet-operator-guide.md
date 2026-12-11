# Wallet guide for partners and administrators

Updated 2 November 2026. This guide describes the corrected Wallet implementation, including shared payment evidence with Finance. Use fictional payments for training. Real receiving accounts, destination ownership and actual bank movements must be verified by the company.

## 1. What Wallet and Finance each mean

Wallet is a USD cash-credit record. It receives approved offline deposits, direct authorized USD adjustments, transferred Finance credit and eligible restorations. Bank transfers are made outside the website.

Finance records booking charges, recognized guest collections, partner payments, debts and credit owed to the partner. A booking using Existing Finance terms keeps its obligation in Finance. It does not automatically debit or credit Wallet. Moving eligible Finance credit into Wallet explicitly consumes that credit once.

Four amounts matter:

- **Total Working Balance:** all cash credit currently recorded in Wallet, including reserved money.
- **Reserved Funds:** amounts committed to pending bookings, proposed increases or unpaid withdrawals.
- **Available to Spend:** total minus active reservations.
- **Eligible Finance Credit:** verified, unreserved Finance credit that passes debt, review and dispute checks.

Example: total $1,000, reservations $300, available $700. Capturing a $100 booking reservation reduces total and reserved by $100; available remains $700. Releasing that reservation increases available by $100 and leaves total unchanged.

A safety restriction can block outgoing activity while balances remain visible. Historical negative Wallet balances remain visible; incoming funds improve that recorded balance. Separate recovery-case debt requires explicit Admin application of available funds. Do not combine Wallet and Finance figures into one amount without examining their source records.

## 2. Find the right screen

Partner: open **Wallet / Business Wallet**. The navbar Wallet popup has Top Up, Move Credit, Withdraw and recent activity.

Admin: open **Partner Wallets**. Choose **Partner Accounts** or **Platform Global Settings**.

Partner Accounts supports server search, status filters, numbered pagination and Open Wallet. Inside a selected Wallet, use **Back to Partner Accounts** to choose another agency. The identity line lets you copy the Partner ID. **Manage** contains **Safety Freeze & Access**, **Policy Overrides** and **Partner Profile & Center**.

The complete review queue appears above the directory when work is pending. **Deposit Proofs** and **Withdrawals** show their own counts and load-more controls. Selecting a queue item opens that exact request for the correct Partner. The navbar's **Review Deposits** and **Process Payouts** also open the complete queue while an individual Wallet is selected. A queue load failure displays Retry; it does not mean there are no pending requests.

The selected Wallet has three areas:

1. **Activity & Ledger:** All Movements, Deposits, Withdrawals, Reservations, Recovery Cases and Audit Events. All Movements combines posted financial movements with outstanding requests and holds. Use the dedicated categories to inspect complete request, reservation or recovery histories. Search applies across matching pages; All Movements supports payment references, booking references, tour names and notes. Use **Next**, **Previous**, **First** and **Rows per page** to navigate. Click a row to open its details; receipt and review buttons work separately.
2. **Bank Accounts:** manage the Partner's payout destinations. The published **Company Receiving Payment Instructions** are also here and inside Add Funds. Withdrawal requests are in Activity > Withdrawals.
3. **Finance Credit & Terms:** inspect credit by currency, open the full Finance ledger, and use authorized policy, safety and Finance controls.

Refresh updates current data. Successful actions also refresh the navbar summary.

The redesigned balance card **Reserved in Escrow** means the same reserved funds explained above: commitments to bookings, changes and withdrawals. It is included in Total Working Balance and excluded from Available to Spend.

## 3. Admin setup

### Receiving methods

Open Platform Global Settings > Receiving Accounts > Add Receiving Method.

Enter the public name, type (bank transfer, InstaPay, mobile wallet or other offline method), accepted enabled currencies, display order, account details and instructions. Dynamic account fields have a label and value. Add Field creates another pair. Enter an audit reason.

- Draft: Admin only.
- Published: available to Partners.
- Disabled: unavailable for new payments.

Manage Method edits through versions. Previously submitted/approved requests retain their original instruction revision. Published configuration supplies the payment instructions in the Workspace and Add Funds popup.

### Payout routes

Open Payout Corridors > Add Payout Route. Enter source currency, payout currency, fixed fee in the source currency, percentage fee, enabled status and reason. Explicitly confirm zero fees when both fees are zero.

The source amount includes fees. Example: source $100 with a $2 fixed fee and 1% fee gives a $3 total fee and $97 before conversion. A Wallet source uses USD. Finance sources use the selected route's source currency. The destination must support the payout currency.

### Booking policy

Configure Global Policy sets only the platform default. A Partner's Policy Override sets only that Partner.

- Optional: choose Wallet or Existing Finance terms.
- Required: sufficient Wallet funding is required on a new first submission.
- Inherit: Partner uses the global rule.

Existing submissions retain their historical policy. Start operational rollout with Optional unless the company has deliberately chosen otherwise.

## 4. Partner adds funds

1. Click Add Funds (Top up).
2. Choose the published receiving method. Read and optionally copy its details and accepted currencies.
3. Pay the company outside the website.
4. Enter the actual transferred amount, currency, reference, optional payment date and optional note.
5. Choose a PDF, JPEG or PNG receipt, maximum 5 MB. Remove file lets you replace it.
6. If the instructions have changed since payment, explicitly acknowledge that the payment used the earlier instructions shown in the request. Never make a second transfer merely because instructions changed.
7. Submit Request.

The request becomes Awaiting review. A receipt alone adds no spendable credit. The Partner may Withdraw Request before a decision. That cancels the review; it does not move money at the bank.

Temporary failures retain entered data, uploaded proof and unchanged request identity while the form remains open. Retry the same action. Closing and starting again is a different form; first check existing history after an uncertain response.

## 5. Admin reviews a deposit

Open the exact request from Deposit Reviews, the Deposits category, a notification, or Details > Review Payment.

Inspect the private receipt and verify the real bank transaction. Record the gross amount allocated to this Wallet deposit, incoming fee, explicit zero-fee confirmation when applicable, exchange rate and review reason. A foreign-rate override requires its source and explanation. A matching reference or receipt triggers a duplicate warning across Wallet funding and Finance payments. Choose existing evidence when allocating its remaining funds; see section 15. Confirm a separate matching payment only after verifying that new money arrived, and record the required explanation.

Calculate & Preview shows gross, fee, conversion and final USD credit. Edit returns to the inputs. Confirm & Credit Wallet posts the approved credit once. Reject Payment Proof records a reason and credits nothing.

Example: 95 EUR gross minus 5 EUR fees gives 90 EUR net. At 0.90 EUR per USD, the credit is $100. The approved rate and result remain fixed after later rate changes.

Approved, Rejected and Withdrawn are terminal request states. A reversed approved payment uses recovery; its approved history is preserved.

## 6. Direct Admin adjustments

**Top Up Funds** opens the audited USD adjustment form. Choose Add Funds or Deduct Funds, enter an amount or preset and a reference, review the projected available balance, and confirm evidence/authority was checked. Attach supporting proof where available. The Admin note is optional; leaving it blank records a default action reason. If entered, use at least five characters. This note is sent to the Partner with the adjustment notification.

Other Admin forms may also make the note optional; the action and actor remain recorded. Action notes can appear in Partner notifications. Deposit reviews and bank-payment finalization still require their explicit review evidence and notes.

Credit Partner Wallet or Deduct from Partner Wallet posts the adjustment immediately. A deduction cannot consume reserved money or exceed available funds. A direct credit is blocked if its reference or receipt matches an existing deposit/direct credit. Investigate the original payment instead of adding it again. Use reviewed deposits for foreign currency, fee calculations and any genuinely separate payment with matching evidence.

Direct adjustments are exceptional authorized accounting actions. Routine bookings, cancellations, bank withdrawals and recoveries have their own linked controls.

Details retains the reference, available amount before/after, postings and attached proof. Partners receive configured notifications.

## 7. Fund a booking

At booking checkout, select Wallet when Optional; Required selects Wallet. The full reviewed B2B USD amount is reserved on submission.

- Admin confirmation captures the reservation and charges Wallet once.
- Rejection, withdrawal or returning the initial request for changes releases its hold.
- Permitted pending edits change the hold atomically with the booking and capacity.
- An unaffordable increase leaves the earlier booking and reservation intact.
- Editing an already reserved request includes its own existing reservation when checking affordability.

For a confirmed booking, an increase reserves only the required extra amount. Until approval, the confirmed itinerary and travelers stay effective. Replacing or withdrawing the proposal adjusts/releases its hold. A decrease restores funds after approval.

Choosing Wallet does not determine who collects from the guest. Expected collection is a plan. Only recognized financial collection changes funding settlement.

For a $100 Wallet-funded booking:

| Recognized FP collection | Final Wallet cost | Separate Finance credit |
|---:|---:|---:|
| $0 | $100 | $0 |
| $60 | $40 | $0 |
| $100 | $0 | $0 |
| $150 | $0 | $50 |

A full cancellation with a $30 final fee restores $70 when no other collection adjustments apply. A partial cancellation leaving $50 service plus a $10 fee retains $60 and restores $40. No-show, consumed extras and later corrections follow the approved booking rules.

An account-funded $100 booking with $60 recognized FP collection leaves $40 in Finance and leaves Wallet cash/reservations unchanged. With $150 collected, Finance holds $50 credit. Completion/reconciliation retries do not create another cash movement.

## 8. Move Finance credit

Click Move Finance Credit. Choose the enabled source currency, inspect eligible credit and any blocking debt, enter a full or partial amount, then Calculate & Preview. Use Maximum fills the available amount. Confirm & Move Credit consumes identified source credit and adds the converted USD amount to Wallet. The internal fee is zero.

Unverified manual credit, active allocations, same-currency debts, unresolved review or disputes can prevent transfer. Different currencies are not silently offset. No eligible credit means no transfer even if other Finance figures show money owed.

## 9. Add and maintain payout destinations

Open Bank Accounts > Add Bank Account. Enter a label, holder name, bank, account number/IBAN, supported currencies, optional bank instructions and reason. The new destination awaits Admin verification.

- View details: opens the actual protected bank details for an authorized Admin or Partner user. Access is automatically recorded with the actor and a default viewing reason. Check the destination's verification status separately: revealing details does not verify the account. A loading/decryption failure displays an error; close and reopen to retry, and investigate before paying.
- Edit: new revision awaiting verification. Previous requests retain their original destination.
- Archive: remove from new selection and preserve history.
- Verify or Revoke: Admin verifies the current active revision or permanently safety-revokes the destination. A revoked destination requires a new destination after investigation.

Revocation moves an in-progress payout to reconciliation required, preserving its reservation. Actual bank outcomes must still be recorded accurately.

Unreadable protected details are excluded from new withdrawal selection and cannot be verified or used to approve/start a payout. Investigate the encryption key or edit/replace the destination, then verify the new revision. The exact old plaintext showcase account has been replaced by an encrypted pending revision; its historical record remains intact.

## 10. Request and process a withdrawal

Partner:

1. Click Withdraw to Bank.
2. Choose Wallet Balance or Finance Credit.
3. Select the enabled route. Finance eligibility and amount labels follow the route's source currency.
4. Choose a verified destination supporting the payout currency.
5. Enter the source amount including fees. Use Maximum is optional.
6. Calculate & Preview. Review source debit, fee, final bank payout, destination and expiry.
7. Submit Withdrawal Request. The source amount is reserved.

Changing a source, route or financial input invalidates the earlier preview. No suitable route, sufficient eligible funds or verified destination means no valid request.

Admin opens Withdrawals > Manage Payout:

- Awaiting review: approve, reject or cancel.
- Approved: take ownership and start offline payment, or cancel before payment.
- Payment in progress: the owner performs the bank transfer outside the website. Only that owner can record the final bank outcome.
- Bank outcome needs reconciliation: funds remain reserved. Verify what happened at the bank.
- Handover: an authorized Admin assigns another eligible payment owner, with an audit reason.

Details > Record verified bank payment requires reference, actual amount, agreed payout currency, actual bank time, proof and reason. Differences require explicit variance confirmation; an overpayment also requires overpayment approval. Paid consumes the source reservation once. The details show agreed and actual amounts, bank time, reference and receipt.

## 11. Withdrawal exceptions

| Case | Action and result |
|---|---|
| Cancel/reject before processing | Release reserved funds. |
| Bank page times out or outcome is uncertain | Mark unknown. Keep the reservation and investigate. Do not automatically retry the actual payment. |
| Verified no payment occurred | Payment owner records verified failure; release funds. |
| Admin proposes different amount/route/destination | Partner reviews fresh terms. Old hold remains until acceptance or cancellation. Source type and source currency remain frozen. |
| Partner accepts revised terms | Adjust the hold and return the request to Awaiting review. |
| Partner declines revised terms | Cancel withdrawal and release funds. Closing the popup alone leaves the request pending. |
| Actual payment below agreed amount | Record the actual outcome with variance confirmation. Restore the eligible shortfall using the agreed conversion; original fee remains. |
| Actual payment above agreed amount | Require explicit variance and overpayment confirmations. Company-funded excess cannot become extra Partner credit. |
| Bank returns paid money | Details > Record verified bank return, with actual amount/currency/time/reference/proof/reason. Record a separate compensating credit, capped to original entitlement after earlier restorations. |

Paid history remains intact. Returns and corrections appear as separate movements.

## 12. Safety, Finance verification and recovery

Safety & Access restricts new outgoing Wallet use and withdrawals. Restoring the manual status does not bypass inactive-company checks or an open recovery case. Incoming verified funds and recording actual bank outcomes remain possible under their appropriate rules.

Finance Credit & Terms includes audited Admin controls:

- Verify legacy Finance credit: search and select an identified credit; explain the supporting evidence.
- Allocate credit to a debt: search/select an identified debt and enter the amount. The offset is explicit and same-currency.
- Correct consumed Finance credit: select a recoverable manual credit/payment already used by transfer or payout. Pending allocated withdrawals must first be cancelled or reconciled.
- Correct a reversed top-up: open the approved deposit's Details and use its linked recovery control.

Recovery takes only unreserved Wallet money, protects existing holds and records residual debt once. Open recovery debt restricts outgoing activity. New deposits do not automatically settle a separate recovery case. Open that case > Apply funds to recovery debt, enter an amount within both available funds and outstanding debt, explain and submit. Partial applications are allowed. Clearing the case removes that recovery restriction, while other restrictions can remain.

The linked negative-balance desk shows negative Wallet accounts. Finance debts remain in the Finance ledger. Send Reminder records real in-app notifications and queues email where configured and enabled. The result reports actual queued counts. No recipients or a settled balance produces an error. Queued email is subject to the delivery service. Tour age on this desk is not a contractual due-date calculation.

## 13. History, popups and common errors

Details shows applicable status, amount, reference, review note, postings, conversion and evidence. Audit Events shows actions and corrective records. Image preview supports zoom, rotation, opening in another tab and download. PDF controls open/download the document. Proofs are private and scoped to the authorized Partner.

Common popup buttons: Submit Request, Calculate & Preview, Edit, the action-specific Confirm button, Cancel/Close, and Discard unsaved changes. Cancel/Close on a form does not automatically cancel an existing financial request unless an explicit cancellation action is confirmed.

- Expired preview or changed rate: Edit and calculate a new preview.
- Stale version: refresh the record and review current status.
- Insufficient funds: add verified credit, release an eligible reservation or choose another permitted source.
- Fees greater than/equal to amount: use a larger amount or review the configured route.
- Unsupported currency: choose a method/route/destination with compatible currencies.
- Duplicate evidence: examine the original bank payment and existing requests.
- Invalid/oversized file: use an actual PDF/JPEG/PNG up to 5 MB.
- Unreadable bank details: investigate encryption/storage or submit a new verified destination.
- Uncertain response: check current history, then retry the unchanged request while retaining the form.

Financial values use exact cents. Historical decisions and financial postings are preserved; correction is evidenced and audited.

## 14. Admin training and operating readiness

Train with these examples: pending/rejected/withdrawn/approved deposits; fees and foreign currency; direct credit and blocked duplicate; booking reserve/release/capture; amendment increase/decrease; recognized guest collection and cancellation; partial Finance transfer; destination edit/archive/revoke; withdrawal cancel/approve/process/unknown/fail/pay/handover/revised terms/return; recovery and restricted spending; older-record search; real reminder queued counts.

Use the read-only Wallet integrity check and investigate findings. Historical link corrections are append-only audit events. A demonstrably unsupported projection can be reset to its authoritative empty journal and sent for Finance evidence review; that process creates no cash and does not invent a bank payment.

Before real operations, company staff must verify real receiving instructions, bank ownership, fees, enabled currencies and rates, private receipt storage, encryption-key backup, role access, MFA where required and notification delivery. Resolve open Finance evidence reviews before treating those bookings as financially settled. A real-world bank payment requires operator verification.

## 15. Shared bank-payment evidence with Finance

Finance payments and Wallet funding now check shared payment evidence. Record one real receipt once, then allocate its verified amount. Funding Wallet does not automatically pay existing Finance debt.

For example, a Partner sends 100 USD. Admin can record 60 USD against Finance debt and allocate the remaining 40 USD to Wallet. When recording the first allocation, enter the verified total received as 100 USD. For the second allocation, choose that existing payment under **Bank payment evidence and allocation**. Search by reference or use the option pages to find an older receipt. The server checks the agency, currency and remaining amount before saving.

For a Wallet deposit review, the gross amount is the amount allocated to that Wallet review. Incoming fees and currency conversion then determine its Wallet credit. Do not enter the full receipt again when only part of it is allocated to Wallet.

If another actual payment has matching evidence, investigate it first. The reviewed deposit workflow requires the duplicate-check confirmation and a clear separate-payment verification note. Finance also requires a verification note for a separate matching payment. A repeated submission or another uploaded copy of a receipt does not establish that more money arrived.

Reversing a Finance payment creates a compensating ledger entry and releases its receipt allocation through a separate recorded reversal. Select that existing evidence when re-recording the corrected Finance payment. The original payment, receipt and reversal remain in history. Wallet recoveries retain their existing explicit recovery controls; they do not automatically make an incoming receipt reusable.

New Finance payouts use Wallet withdrawals, including agencies whose Wallet has not previously been opened. A net Finance credit still needs eligibility verification and the required withdrawal controls.

From supported Wallet record details, **Open independent case** links the actual deposit, transaction or withdrawal. A case decision records an investigation outcome. Any financial correction or bank refund needs its own authorized operation.
