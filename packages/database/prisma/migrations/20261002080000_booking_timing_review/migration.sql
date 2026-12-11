ALTER TABLE "bookings"
  ADD COLUMN "service_timing_source" VARCHAR(40),
  ADD COLUMN "service_timing_review_reason" VARCHAR(200);
-- Retain complete bulk membership and product-access changes in the existing
-- immutable audit stream rather than truncating their before/after history.
ALTER TABLE "administrative_audit_events" ALTER COLUMN "detail" TYPE TEXT;
