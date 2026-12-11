ALTER TABLE "bookings" ADD COLUMN "cancelled_entitlement_amount" DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (cancelled_entitlement_amount >= 0);
ALTER TABLE "product_exception_rules" ADD COLUMN "adult_fee_usd" DECIMAL(12,2), ADD COLUMN "child_fee_usd" DECIMAL(12,2), ADD COLUMN "infant_fee_usd" DECIMAL(12,2);
ALTER TABLE "product_exception_rules" ADD CONSTRAINT "product_exception_age_fees_nonnegative" CHECK
  ((adult_fee_usd IS NULL OR adult_fee_usd >= 0) AND (child_fee_usd IS NULL OR child_fee_usd >= 0) AND (infant_fee_usd IS NULL OR infant_fee_usd >= 0));
ALTER TABLE "booking_exception_cases" ALTER COLUMN "requested_by_id" DROP NOT NULL,
  ADD COLUMN "automatic" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "affected_adult_count" INTEGER NOT NULL DEFAULT 0 CHECK (affected_adult_count >= 0),
  ADD COLUMN "affected_child_count" INTEGER NOT NULL DEFAULT 0 CHECK (affected_child_count >= 0),
  ADD COLUMN "affected_infant_count" INTEGER NOT NULL DEFAULT 0 CHECK (affected_infant_count >= 0),
  ADD COLUMN "affected_entitlement_amount" DECIMAL(14,2), ADD COLUMN "decision_details" JSONB;
ALTER TABLE "capacity_reservation_events" ALTER COLUMN "actor_id" DROP NOT NULL;
ALTER TABLE "booking_exception_cases" DROP CONSTRAINT "booking_exception_cases_decision_check";
ALTER TABLE "booking_exception_cases" ADD CONSTRAINT "booking_exception_cases_decision_check" CHECK (
  (status='PENDING' AND final_amount IS NULL AND decided_by_id IS NULL AND decided_at IS NULL) OR
  (status<>'PENDING' AND (decided_by_id IS NOT NULL OR automatic) AND decided_at IS NOT NULL AND
    ((status='REJECTED' AND final_amount IS NULL) OR (status<>'REJECTED' AND final_amount IS NOT NULL)))
);
CREATE OR REPLACE FUNCTION "protect_decided_booking_exception_case"() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP='DELETE' OR OLD.status<>'PENDING' THEN RAISE EXCEPTION 'A decided booking exception is immutable.'; END IF;
  IF NEW.booking_id<>OLD.booking_id OR NEW.kind<>OLD.kind OR NEW.request_note<>OLD.request_note OR NEW.proposed_amount<>OLD.proposed_amount OR
    NEW.policy_snapshot IS DISTINCT FROM OLD.policy_snapshot OR NEW.requested_by_id IS DISTINCT FROM OLD.requested_by_id OR
    NEW.requested_at<>OLD.requested_at OR NEW.currency_code<>OLD.currency_code OR NEW.automatic<>OLD.automatic OR
    NEW.affected_adult_count<>OLD.affected_adult_count OR NEW.affected_child_count<>OLD.affected_child_count OR
    NEW.affected_infant_count<>OLD.affected_infant_count OR NEW.affected_entitlement_amount IS DISTINCT FROM OLD.affected_entitlement_amount THEN
    RAISE EXCEPTION 'The submitted exception request is immutable.';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;
