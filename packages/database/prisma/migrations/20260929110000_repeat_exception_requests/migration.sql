ALTER TABLE "booking_exception_cases" DROP CONSTRAINT "booking_exception_cases_booking_id_key";
CREATE INDEX "booking_exception_cases_booking_id_requested_at_idx"
  ON "booking_exception_cases"("booking_id", "requested_at");
CREATE UNIQUE INDEX "booking_exception_one_pending_per_booking"
  ON "booking_exception_cases"("booking_id") WHERE "status" = 'PENDING';
