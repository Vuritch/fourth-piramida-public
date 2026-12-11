# Collection confirmation and current financial interface

## Behavior

Platform collection entries now default to a pending partner confirmation. A pending request is not a received payment and prevents automatic completion collection from assuming the same payment. The owning partner confirms it with `collections.record`; platform users cannot approve their own proposal. Platform users may explicitly bypass confirmation when recording a verified payment. Cancelled proposals cannot subsequently post a payment.

Creation, receipt reservation, approval, immutable collection posting, completion reconciliation, audit history and notifications use the same serializable financial transaction. Repeated submissions retain their request ID; changed payloads with that ID are rejected. An already approved proposal returns its original collection. Pending proofs stay reserved and cannot be reused by another request.

Current account, company, staff capabilities and booking assignment are checked again. Collection notifications require `collections.view`. On completed bookings with an automatic collection, admins use **Correct amount** instead of adding another manual payment on top of the automatic record.

The Wallet and statement redesign is retained, including the new payment review wording, expandable movement details and corrected negative-balance KPI. Both Wallet and eligible Finance credit remain available as withdrawal funding sources. Changing the funding source invalidates the preview and recalculates the compatible currency corridor.

An unavailable Finance balance stays explicitly unavailable and disables balance-dependent actions. It is never shown as an established zero balance. Statement tour and extra columns split the actual saved charge once; mismatched or foreign-currency breakdowns fall back to the actual total. Refunds increase the displayed collection movement instead of appearing as another received payment. Unverified per-person price estimates have been removed from the statement table.

## Statements and payment instructions

Statement references retain the complete unique statement identifier. Amounts come from immutable ledger lines and frozen commercial context. Tour/extra breakdowns are shown only when their currency and sum agree with the actual charge. Actual collection movements are counted once; ordinary payments and credits are not labelled guest collections.

Published platform receiving methods supply bank instructions in PDFs and the payment proof form. Partner payout bank destinations are never used as platform receiving instructions. If no published method supports the currency, the interface asks the user to contact Admin. No invented bank account, tax registration or office address is used as a production fallback. A temporary configuration error remains visible and can be retried.

## Deployment and verification

Apply `20261108133000_booking_collection_confirmation_requests`, then `20261108160000_collection_confirmation_guards`, before deploying the API/worker and interface. These are additive migrations; the earlier request migration is preserved unchanged. The guards protect company ownership, positive amounts, immutable decisions, receipt uniqueness and matching approved collections. Earlier migrations, including automatic collection provenance, are prerequisites.

Verification uses owned disposable `fp_test_*` schemas. It does not migrate the application database. Focused tests cover concurrent create/approve, replay mismatches, cancellation races, receipt ownership/reuse, current staff access, notification isolation and rollback/retry when reconciliation fails. Browser checks cover the actual partner confirmation and retry flow, existing Wallet operations, languages, mobile and dark mode.
