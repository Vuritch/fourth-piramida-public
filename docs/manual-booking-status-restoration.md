# Manual test guide: cancellation and restoration

Use a newly created test booking for changes you want to repeat. The migration preserves existing bookings, accepted prices, receipts and financial history.

## What changed

- Platform Admin owners have **Change booking status** in **Bookings → More booking actions**, in the booking-details footer, and in cancellation management.
- The dialog supports **Restore cancelled guests**, including individual adults, children and infants. It shows the accepted tour amount, reversed cancellation fees, resulting guests, capacity, funding and projected balance impact before confirmation.
- Past tours offer **Completed / Cancelled**; tours that have not ended offer **Confirmed / Cancelled**. Ordinary booking-detail editing remains locked on closed bookings.
- Partners have **Request guest restoration** on bookings with cancelled guests. Requests require approval and expire at departure.
- Owners review these requests in **Approval Queue → Restoration requests**. Notification links open the relevant request or booking restoration history.
- Missing required documents after departure require explicit waivers. Automatic document cancellation and its configured fees remain active.
- Previous cancellation decisions, corrections, restoration requests, guest selections, and compensating financial entries remain in history. Operational completion and financial settlement are separate.

## 1. Full restoration before departure — owner

1. Create and confirm a booking for a future tour, with two adults and one child.
2. Open **Bookings → More booking actions → Cancellation** and cancel the full booking. You can choose a custom fee and reason to make the reversal easy to inspect.
3. On the cancelled row, open **More booking actions → Change booking status**.
4. Keep **Restore cancelled guests**, select all guests, and inspect **Reviewed impact**.
5. Enter a reason of at least ten characters, then click **Confirm booking correction**.
6. Close and reopen the booking.

Expected: the booking is Confirmed, all three guests are active, cancellation fees for those guests are reversed, seats are reacquired, and correction history contains the reason. Existing receipts and original cancellation records remain.

## 2. Selected guests and repeated restoration — owner

For an easy arithmetic check, use an accepted booking price of Adult $100, Child $50, with two adults and one child: $250 total. Cancel all guests with a custom $50 cancellation fee.

1. Open **Change booking status** and select only one adult.
2. Verify the preview restores $100 of tour entitlement and reverses $20 of cancellation fee.
3. Confirm with a reason.
4. Reopen the dialog and inspect the remaining cancelled guests.
5. Restore the child, then restore the final adult in a third operation.

Expected: the first restoration leaves one active adult and $30 in cancellation fees for the remaining cancelled guests. Previously restored guests cannot be selected again. The final restoration returns the full $250 tour entitlement and reverses the remaining applicable cancellation fee without rounding leftovers. Other currencies use the accepted conversion and settlement-currency amounts.

## 3. Past cancelled tour → Completed — owner

1. Choose a cancelled booking whose frozen tour end is in the past.
2. Open **Change booking status**.
3. Select the guests who actually attended. The restoration target is Completed.
4. If required documents are missing, verify confirmation is blocked until you explicitly check each document waiver.
5. Enter a reason and confirm.

Expected: the booking becomes Completed. Confirmed is not offered for an ended tour. The restored tour settlement is marked for financial review/posting; changing operational status does not silently claim that settlement is complete. Deleted documents remain unavailable.

## 4. Completed → Cancelled — owner

1. Choose a Completed test booking.
2. Open **Change booking status** and choose **Cancelled**.
3. Review the policy fee, or select a supported fee method such as Custom amount.
4. Enter a reason and confirm.
5. Inspect the cancellation history and Financial Ledger.

Expected: the booking becomes Cancelled, the reviewed fee applies, and previous recognized tour postings receive linked reversals when necessary. Actual payment/collection records remain. Restoring and posting the booking again must not duplicate its original settlement.

## 5. Partner request and owner approval

1. As Partner, find a future booking with cancelled guests.
2. Open **More booking actions → Request guest restoration**.
3. Select all or some cancelled guests, review the amounts, enter a reason, and click **Send restoration request**.
4. Confirm the booking remains cancelled or retains its existing active guests while the request is pending.
5. As owner, open **Approval Queue → Restoration requests → Review restoration request**.
6. Check the requested selection and fresh impact, enter the owner’s reason, and click **Approve restoration**.
7. Return to the partner booking.

Expected: only approval restores the requested guests. Both sides see the decision and history, and the booking counts update. Platform staff do not receive owner-only correction/approval controls.

## 6. Reject, withdraw, and expire requests

- **Reject:** submit another request and reject it as owner with a reason. No guests, seats or charges should change.
- **Withdraw:** submit a request and use **Withdraw restoration request** as Partner before departure. The original cancellation stays intact.
- **Expire:** submit shortly before an actual scheduled departure and leave it undecided. At departure it becomes Expired and cannot be approved. Expiry is also enforced when opening or deciding the request, even if background processing is delayed.
- **Independent correction:** an expired request shows **Start separate correction** to the owner. The partner cannot request restoration after departure.

## 7. Extra services, capacity and wallet funding

1. Repeat restoration with a passenger-priced extra using different adult/child/infant prices.
2. Select a subset of cancelled guests. If the extra allocation is ambiguous, enter the quantities to restore for each age.
3. Confirm quantities cannot exceed either the selected guests or remaining cancelled extra quantities.
4. Archive the extra after booking and repeat: accepted prices must still be used.
5. Check that consumed services remain protected and visible.
6. For a capacity-limited tour, fill the released seats with another booking and attempt restoration.
7. For a prepaid wallet booking, attempt restoration without enough available funds, then fund the wallet and retry with a new preview.

Expected: accepted age prices are retained, unavailable capacity or funding blocks the change without partial updates, and retrying after resolving the issue succeeds.

## 8. Automatic document cancellation

1. Confirm a test booking for a tour requiring documents and leave one required document missing.
2. Verify the advance warning identifies the missing document.
3. At departure, verify automatic cancellation, released capacity and the configured policy fee.
4. Refresh repeatedly or wait for another background run.
5. Restore after departure as owner using an explicit waiver.

Expected: automatic cancellation and fees occur once. Missing hotel/room alone does not trigger document cancellation. The waiver and restoration reason remain in history.

## 9. Conflict, failure, and display checks

- Open a correction in two browser tabs. Save in one, then attempt the old preview in the other. The second tab must require an explicit reload and retain its typed reason.
- Double-click confirmation. Only one correction and one set of financial changes should be created.
- Temporarily interrupt a preview/load/save request in browser developer tools. Errors must be visible, typed values retained, and stale/malformed previews unable to confirm.
- Check the distinct saved-but-refresh-failed message; retrying refresh must not create another correction.
- Check the dialog on desktop/mobile, light/dark, Arabic RTL, and with keyboard navigation. Escape closes an idle dialog and returns focus; it cannot dismiss a pending save.
- Confirm dates remain numeric DD-MM-YYYY and history/financial entries remain readable after reopening.

## 10. Revise an approved cancellation fee — owner

1. Open a cancelled test booking’s **More booking actions → View cancellation**.
2. Click **Edit an approved cancellation** and select the relevant cancellation if there is more than one.
3. Set **Cancellation fee** to **Custom amount**, enter a different fee, and give a reason of at least ten characters.
4. Click **Save cancellation fee and reason** and confirm the displayed action.
5. Reopen cancellation history and the Financial Ledger. Then restore some guests and repeat the fee revision on the remaining cancellation.

Expected: the booking stays cancelled unless you separately restore guests. History retains the original fee/reason and the revision; posted financial changes use reversals and replacement charges. After partial restoration, the fee is bounded by the remaining cancelled entitlement and consumed-service floor. Partners and platform staff do not receive approved-fee revision controls.

## Automated verification

The dedicated command is `pnpm test:status-restoration`. The final run passed 7 unit/access checks, 14 browser checks using the actual dialog/approval-queue components, and 35 database integration checks in disposable schemas. The broader regression runs also passed 68 booking/pickup/extra-service/access integration checks, 25 partner-editing browser checks, 4 cancellation browser checks, and the operational-completion finance test. Type, lint, localization and production-build checks passed. Desktop/light and mobile/Arabic/dark screenshots were visually reviewed, with automated accessibility checks.

The additive migration is applied to the local application database. Before/after verification recorded 63 existing bookings, 29 accepted snapshots and 6 ledger entries unchanged; automated tests created no correction records in the application schema. These tests use isolated schemas/fixtures and do not change your existing bookings. Live email delivery was not sent as part of these checks; notification record/deep-link behavior is covered by the workflows.
