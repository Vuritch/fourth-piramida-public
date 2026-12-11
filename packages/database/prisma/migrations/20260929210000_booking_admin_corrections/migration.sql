CREATE TABLE "booking_admin_correction_events" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "booking_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "reason" VARCHAR(1000) NOT NULL,
  "before" JSONB NOT NULL,
  "after" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "booking_admin_correction_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "booking_admin_correction_events_reason_check" CHECK (length(trim("reason")) BETWEEN 10 AND 1000),
  CONSTRAINT "booking_admin_correction_events_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_admin_correction_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "booking_admin_correction_events_booking_id_created_at_idx" ON "booking_admin_correction_events"("booking_id", "created_at");
CREATE FUNCTION "protect_booking_admin_correction_events"() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Booking correction events are immutable.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "booking_admin_correction_events_immutable_guard" BEFORE UPDATE OR DELETE ON "booking_admin_correction_events"
  FOR EACH ROW EXECUTE FUNCTION "protect_booking_admin_correction_events"();
