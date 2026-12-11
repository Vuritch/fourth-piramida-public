ALTER TYPE "ledger_entry_type" ADD VALUE 'MANUAL_ADJUSTMENT';

ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_sign_by_type";
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_sign_by_type" CHECK (
  ("type" IN ('BOOKING_B2B_CHARGE', 'PARTNER_PAYOUT') AND "signed_amount" > 0) OR
  ("type" IN ('FP_COLLECTION_APPLIED_TO_B2B', 'PARTNER_CREDIT', 'PARTNER_PAYMENT') AND "signed_amount" < 0) OR
  "type" IN ('REVERSAL', 'COLLECTION_RECONCILIATION', 'MANUAL_ADJUSTMENT')
);
