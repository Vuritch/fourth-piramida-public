# Automatic tour collections and actual-amount corrections

This change implements the financial rule confirmed before branch synchronization. The subsequent partner confirmation workflow is documented in `collection-confirmation-2026-11-08.md`.

## Resulting behavior

- For Fourth Piramida collection mode, completion records the expected guest payment only when there is no existing collection history. A partial manual payment, refund or reversed payment prevents the system from assuming another full payment.
- The automatic record is visibly labelled in Customer Collections. It uses an inactive system payment method that cannot be selected or edited as an ordinary payment method.
- Clean completed bookings are posted by the existing completion worker. An interrupted financial transaction is retried on a later worker run. Missing exchange rates and existing financial reviews continue to require resolution.
- The partner's earnings above the confirmed tour entitlement go to Wallet. Earnings no longer automatically offset unrelated commercial debts; those use the existing explicit Finance allocation workflow.
- Admins and explicitly authorized platform staff can select **Correct amount** on a posted completed payment, enter the actual collected amount and supply a reason. Staff need both recording and reversal permissions and access to that booking. Partners cannot use this operation.
- Corrections append immutable records and compensating postings. Issued history is not rewritten. Zero is supported without creating an invalid zero-value payment. An unchanged retry uses the same request ID and cannot post twice.
- Corrections preserve frozen exchange rates. If the original credit was spent, the available portion is recovered and the remainder becomes recovery debt. Pending payout reservations remain protected. A later restoration repays only related recovery debt from the new correction credit.

## Example

The confirmed company entitlement is $100 and the expected guest payment is $150. With no manual payment, completion records $150 and credits $50 earnings to Wallet.

An admin later verifies that only $30 was collected. The system reverses the $150 record, records $30 and removes the previously credited $50 earnings. For an account-funded booking, $70 is due in Finance. For a Wallet-funded booking, the original Wallet funding covers that $70 again. Restoring the collection to $150 reverses those compensations without duplicating the original earnings.

## Deployment

Apply the additive `20261107210000_automatic_collection_provenance` migration before deploying the API/worker and web interface. It adds collection provenance, enforces one automatic completion record per booking and permits a system payment method without a human creator. No application data was migrated by the verification runs; tests use disposable schemas.

Legacy automatic settlements that already offset other debts are blocked from this correction until an admin reviews the allocation. Their historical postings are preserved.
