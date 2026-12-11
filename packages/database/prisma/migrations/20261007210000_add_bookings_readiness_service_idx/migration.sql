-- CreateIndex
CREATE INDEX IF NOT EXISTS "bookings_readiness_service_idx" ON "bookings"("approval_status", "readiness_status", "service_starts_at");
