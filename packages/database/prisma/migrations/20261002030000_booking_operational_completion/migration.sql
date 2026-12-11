ALTER TABLE "bookings"
  ADD COLUMN "service_starts_at" TIMESTAMPTZ(3),
  ADD COLUMN "service_ends_at" TIMESTAMPTZ(3),
  ADD COLUMN "operational_completed_at" TIMESTAMPTZ(3),
  ADD COLUMN "financial_posted_at" TIMESTAMPTZ(3),
  ADD CONSTRAINT "booking_service_timing_valid" CHECK (
    "service_ends_at" IS NULL OR
    ("service_starts_at" IS NOT NULL AND "service_ends_at" > "service_starts_at")
  );

-- Previous Completed records could only be completed after financial posting.
-- Exceptional bookings also already passed through the immutable ledger flow,
-- including waived zero-charge cases that have no nonzero ledger entries.
UPDATE "bookings" SET "financial_posted_at" = "updated_at"
WHERE "completion_status" = 'COMPLETED' OR "exception_status" <> 'NONE';
UPDATE "bookings" SET "operational_completed_at" = "updated_at"
WHERE "completion_status" = 'COMPLETED';

-- The service start was frozen in the commercial snapshot. Older snapshots
-- did not freeze duration, so do not guess their end time from edited products.
UPDATE "bookings" b SET "service_starts_at" =
  (s."details" #>> '{exceptionPolicy,serviceStartsAt}')::timestamptz
FROM "booking_commercial_snapshots" s
WHERE s."booking_id" = b."id" AND pg_input_is_valid(
  s."details" #>> '{exceptionPolicy,serviceStartsAt}', 'timestamp with time zone') AND
  s."details" #>> '{exceptionPolicy,serviceStartsAt}' ~
    '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$';

CREATE INDEX "bookings_auto_completion_idx" ON "bookings"
  ("approval_status", "completion_status", "exception_status", "service_ends_at");

CREATE FUNCTION "protect_booking_financial_posted_at"() RETURNS TRIGGER AS $$
BEGIN
  IF OLD."financial_posted_at" IS NOT NULL AND
    NEW."financial_posted_at" IS DISTINCT FROM OLD."financial_posted_at" THEN
    RAISE EXCEPTION 'The initial booking financial posting time is immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "booking_financial_posted_at_guard"
  BEFORE UPDATE ON "bookings"
  FOR EACH ROW EXECUTE FUNCTION "protect_booking_financial_posted_at"();
