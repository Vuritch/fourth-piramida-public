CREATE TYPE "booking_exception_kind" AS ENUM ('CANCELLATION', 'NO_SHOW');
CREATE TYPE "booking_exception_charge_kind" AS ENUM ('NONE', 'PERCENTAGE', 'FIXED_USD', 'FULL');
CREATE TYPE "booking_exception_case_status" AS ENUM ('PENDING', 'REJECTED', 'APPLIED', 'WAIVED', 'OVERRIDDEN');

CREATE TABLE "product_exception_rules" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "kind" "booking_exception_kind" NOT NULL,
  "minimum_hours_before_service" INTEGER NOT NULL,
  "charge_kind" "booking_exception_charge_kind" NOT NULL,
  "charge_value" DECIMAL(12,2) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_exception_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_exception_rule_unique_window" UNIQUE ("product_id", "kind", "minimum_hours_before_service"),
  CONSTRAINT "product_exception_rules_hours_check" CHECK ("minimum_hours_before_service" >= 0 AND ("kind" <> 'NO_SHOW' OR "minimum_hours_before_service" = 0)),
  CONSTRAINT "product_exception_rules_value_check" CHECK (
    ("charge_kind" IN ('NONE', 'FULL') AND "charge_value" = 0) OR
    ("charge_kind" = 'PERCENTAGE' AND "charge_value" > 0 AND "charge_value" <= 100) OR
    ("charge_kind" = 'FIXED_USD' AND "charge_value" > 0)
  ),
  CONSTRAINT "product_exception_rules_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "product_exception_rules_product_id_kind_idx" ON "product_exception_rules"("product_id", "kind");

CREATE TABLE "booking_exception_cases" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "booking_id" UUID NOT NULL,
  "kind" "booking_exception_kind" NOT NULL,
  "status" "booking_exception_case_status" NOT NULL DEFAULT 'PENDING',
  "request_note" VARCHAR(1000) NOT NULL,
  "proposed_amount" DECIMAL(14,2) NOT NULL,
  "final_amount" DECIMAL(14,2),
  "currency_code" CHAR(3) NOT NULL,
  "policy_snapshot" JSONB NOT NULL,
  "requested_by_id" UUID NOT NULL,
  "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decision_reason" VARCHAR(1000),
  "decided_by_id" UUID,
  "decided_at" TIMESTAMPTZ(3),
  CONSTRAINT "booking_exception_cases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "booking_exception_cases_booking_id_key" UNIQUE ("booking_id"),
  CONSTRAINT "booking_exception_cases_amount_check" CHECK ("proposed_amount" >= 0 AND ("final_amount" IS NULL OR "final_amount" >= 0)),
  CONSTRAINT "booking_exception_cases_decision_check" CHECK (
    ("status" = 'PENDING' AND "final_amount" IS NULL AND "decided_by_id" IS NULL AND "decided_at" IS NULL) OR
    ("status" <> 'PENDING' AND "decided_by_id" IS NOT NULL AND "decided_at" IS NOT NULL AND
      (("status" = 'REJECTED' AND "final_amount" IS NULL) OR ("status" <> 'REJECTED' AND "final_amount" IS NOT NULL)))
  ),
  CONSTRAINT "booking_exception_cases_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_exception_cases_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_exception_cases_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "booking_exception_cases_status_requested_at_idx" ON "booking_exception_cases"("status", "requested_at");

CREATE FUNCTION "protect_decided_booking_exception_case"() RETURNS TRIGGER AS $$
BEGIN
  IF OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'A decided booking exception is immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "booking_exception_case_final_guard" BEFORE UPDATE OR DELETE ON "booking_exception_cases"
  FOR EACH ROW EXECUTE FUNCTION "protect_decided_booking_exception_case"();

ALTER TYPE "ledger_entry_type" ADD VALUE 'CANCELLATION_CHARGE';
ALTER TYPE "ledger_entry_type" ADD VALUE 'NO_SHOW_CHARGE';
ALTER TYPE "ledger_entry_type" ADD VALUE 'FP_COLLECTION_APPLIED_TO_EXCEPTION';
ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_sign_by_type";
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_sign_by_type" CHECK (
  ("type" IN ('BOOKING_B2B_CHARGE', 'PARTNER_PAYOUT', 'CANCELLATION_CHARGE', 'NO_SHOW_CHARGE') AND "signed_amount" > 0) OR
  ("type" IN ('FP_COLLECTION_APPLIED_TO_B2B', 'FP_COLLECTION_APPLIED_TO_EXCEPTION', 'PARTNER_CREDIT', 'PARTNER_PAYMENT') AND "signed_amount" < 0) OR
  "type" IN ('REVERSAL', 'COLLECTION_RECONCILIATION', 'MANUAL_ADJUSTMENT')
);
