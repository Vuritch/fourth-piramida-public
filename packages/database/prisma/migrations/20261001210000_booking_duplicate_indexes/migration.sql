CREATE FUNCTION "normalize_booking_duplicate_field"(value TEXT) RETURNS TEXT AS $$
  SELECT NULLIF(lower(regexp_replace(btrim(value), '[[:space:]]+', ' ', 'g')), '');
$$ LANGUAGE SQL IMMUTABLE PARALLEL SAFE;
CREATE INDEX "bookings_duplicate_reference_idx" ON "bookings"
  ("partner_company_id", "product_id", "service_date", "normalize_booking_duplicate_field"("partner_reference"))
  WHERE "exception_status" = 'NONE' AND "approval_status" IN ('SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'RESUBMITTED', 'CONFIRMED');
CREATE INDEX "bookings_duplicate_guest_idx" ON "bookings"
  ("partner_company_id", "product_id", "service_date", "normalize_booking_duplicate_field"("lead_guest_name"), "adult_count", "child_count", "infant_count")
  WHERE "exception_status" = 'NONE' AND "approval_status" IN ('SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'RESUBMITTED', 'CONFIRMED');
