ALTER TABLE "bookings" ADD COLUMN "readiness_status" VARCHAR(20) NOT NULL DEFAULT 'PENDING', ADD COLUMN "missing_requirements" JSONB NOT NULL DEFAULT '[]';
CREATE TABLE "booking_requirement_waivers" (
  id UUID PRIMARY KEY DEFAULT uuidv7(), booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  requirement_key VARCHAR(140) NOT NULL, reason VARCHAR(1000) NOT NULL CHECK (length(trim(reason))>=10), actor_id UUID NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX "booking_requirement_waivers_booking_id_requirement_key_key" ON "booking_requirement_waivers"(booking_id,requirement_key);
CREATE TRIGGER "booking_requirement_waiver_immutable" BEFORE UPDATE OR DELETE ON "booking_requirement_waivers" FOR EACH ROW EXECUTE FUNCTION "protect_booking_commercial_revisions"();
CREATE TRIGGER "booking_requirement_waiver_truncate_guard" BEFORE TRUNCATE ON "booking_requirement_waivers" FOR EACH STATEMENT EXECUTE FUNCTION "protect_booking_commercial_revisions"();
ALTER TABLE "booking_exception_cases" ADD COLUMN "system_decided" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "booking_exception_cases" DROP CONSTRAINT "booking_exception_cases_decision_check";
ALTER TABLE "booking_exception_cases" ADD CONSTRAINT "booking_exception_cases_decision_check" CHECK (
  (status='PENDING' AND final_amount IS NULL AND decided_by_id IS NULL AND decided_at IS NULL AND NOT system_decided) OR
  (status<>'PENDING' AND (decided_by_id IS NOT NULL OR automatic OR system_decided) AND decided_at IS NOT NULL AND
    ((status='REJECTED' AND final_amount IS NULL) OR (status<>'REJECTED' AND final_amount IS NOT NULL)))
);
CREATE INDEX "bookings_requirements_job_idx" ON "bookings"(service_starts_at) WHERE approval_status='CONFIRMED' AND exception_status='NONE' AND business_rules_version>=2;
