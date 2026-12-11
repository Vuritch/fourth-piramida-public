ALTER TABLE "bookings"
  ADD COLUMN "pickup_local_time" VARCHAR(5),
  ADD COLUMN "pickup_meeting_point" VARCHAR(500),
  ADD COLUMN "pickup_partner_note" VARCHAR(1000),
  ADD COLUMN "pickup_internal_note" VARCHAR(1000),
  ADD COLUMN "pickup_assigned_by_id" UUID,
  ADD COLUMN "pickup_assigned_at" TIMESTAMPTZ(3),
  ADD CONSTRAINT "bookings_pickup_local_time_check" CHECK ("pickup_local_time" IS NULL OR "pickup_local_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  ADD CONSTRAINT "bookings_pickup_assignment_shape" CHECK (("pickup_assigned_at" IS NULL) = ("pickup_assigned_by_id" IS NULL)),
  ADD CONSTRAINT "bookings_pickup_assigned_by_id_fkey" FOREIGN KEY ("pickup_assigned_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "booking_pickup_assignment_events" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "booking_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "before" JSONB NOT NULL,
  "after" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "booking_pickup_assignment_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "booking_pickup_assignment_events_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_pickup_assignment_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "booking_pickup_assignment_events_booking_id_created_at_idx" ON "booking_pickup_assignment_events"("booking_id", "created_at");
CREATE FUNCTION "protect_booking_pickup_assignment_events"() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Pickup assignment events are immutable.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "booking_pickup_assignment_events_immutable_guard" BEFORE UPDATE OR DELETE ON "booking_pickup_assignment_events"
  FOR EACH ROW EXECUTE FUNCTION "protect_booking_pickup_assignment_events"();
