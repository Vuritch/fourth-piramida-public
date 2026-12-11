-- Schema-only forward migration. Existing Booking/finance/history rows are not
-- repaired. INVALIDATED closes an unusable proposal without approving/rejecting
-- its terms, including a system closure at the frozen service end.
BEGIN;
ALTER TABLE "booking_amendments" DROP CONSTRAINT "booking_amendments_status_check";
ALTER TABLE "booking_amendments" ADD CONSTRAINT "booking_amendments_status_check"
  CHECK ("status" IN ('PENDING', 'APPLIED', 'REJECTED', 'INVALIDATED'));

CREATE OR REPLACE FUNCTION "protect_booking_amendment_final"() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Final amendment decisions are immutable.';
  END IF;
  IF NEW.id <> OLD.id OR NEW.proposed_fields IS DISTINCT FROM OLD.proposed_fields OR NEW.booking_id <> OLD.booking_id OR
    NEW.requested_by_id <> OLD.requested_by_id OR NEW.booking_version <> OLD.booking_version OR NEW.proposed_quote IS DISTINCT FROM OLD.proposed_quote OR
    NEW.requested_by_name <> OLD.requested_by_name OR NEW.request_reason <> OLD.request_reason OR NEW.requested_at <> OLD.requested_at THEN
    RAISE EXCEPTION 'The submitted amendment is immutable.';
  END IF;
  IF NEW.status NOT IN ('APPLIED', 'REJECTED', 'INVALIDATED') OR NEW.decided_at IS NULL OR
    NEW.decision_reason IS NULL OR length(trim(NEW.decision_reason)) < 10 OR
    (NEW.status IN ('APPLIED', 'REJECTED') AND NEW.decided_by_id IS NULL) THEN
    RAISE EXCEPTION 'A final amendment decision needs a time, clear reason and a user actor except for invalidation.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
COMMIT;
