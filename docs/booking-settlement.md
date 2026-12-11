# Booking settlement

The accepted B2B entitlement belongs to Fourth Piramida. Expected FP Collection is a requested customer collection; only actual recorded collections affect settlement. Operational completion, readiness and financial posting are separate states.

Before Partner payments or FP payouts, in the same settlement currency:

`bookingSettlement = remainingAcceptedB2bEntitlement - actualCustomerCollectionsReceivedByFp`

Positive means the Partner owes FP; negative means FP owes the Partner. Accepted amendments use immutable commercial revisions, while partial cancellation records the canceled entitlement separately. The original confirmation snapshot remains preserved. Cross-currency actual collections use their approved frozen conversion, not today's rate.

| Remaining B2B | Actual FP collection | Settlement |
| --- | --- | --- |
| 100 USD | 0 USD | Partner owes FP 100 USD |
| 100 USD | 60 USD | Partner owes FP 40 USD |
| 100 USD | 100 USD | Neutral |
| 100 USD | 140 USD | FP owes Partner 40 USD |

FP collections above net entitlement create Partner credit that transfers automatically to the Partner Wallet. Partner payments and FP payouts reduce obligations through their own immutable entries. For historical bookings with a quoted customer selling price, collections above the quote are Partner earnings and can settle automatically. The simplified booking flow accepts bookings without a customer selling price.

## Immutable postings and exceptions

Ledger signs use the Partner's perspective: positive means debt to FP, negative means credit owed by FP. Normal posting can record the B2B charge, FP collection applied to that charge and remaining Partner credit separately. A Partner payment is negative; an FP payout is positive. Reversals negate original entries; corrections add replacement entries. Balances remain separate by currency.

Financial posting follows reviewed completion and checks actual collections and anomalies. Late collections/refunds can open a further review reconciled through a separate entry. Completing a tour with missing operational requirements does not silently settle finance.

Frozen cancellation rules govern approved exception charges. An approved exception charge is a separate fact; its settlement is `finalExceptionCharge - actualCustomerCollectionsReceivedByFp` before Partner payments/payouts. A waiver has zero exception charge. Cancellation releases the applicable cancelled capacity. Legacy no-show ledger identifiers remain historical evidence. Extra-service cancellation follows [the approved Booking rules](booking-workflows.md).

Ledger triggers reject updates, deletes and truncation. Runtime production roles must not own the ledger or disable its guards; use a separate migration owner. See [payment terms](payment-terms.md), [reports](reports.md) and [operations](operations-runbook.md).

Cancellation fee revisions reverse active case postings and append replacements. Restoration reverses the closing cancellation and restores the accepted commitment. Both reconcile wallet funding inside the transaction. Restoring a prepaid Booking reacquires available funds under ordinary wallet outgoing checks; insufficient funding rolls back restoration. Earlier partial cancellation charges remain.
