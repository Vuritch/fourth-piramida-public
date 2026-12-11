CREATE TYPE "capacity_reservation_status" AS ENUM ('HELD', 'CONFIRMED', 'RELEASED');

CREATE TABLE "capacity_reservations" (
  "booking_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "service_date" DATE NOT NULL,
  "departure_local_time" VARCHAR(5),
  "capacity_mode" "product_capacity_mode" NOT NULL,
  "units" INTEGER NOT NULL,
  "status" "capacity_reservation_status" NOT NULL DEFAULT 'HELD',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "capacity_reservations_pkey" PRIMARY KEY ("booking_id"),
  CONSTRAINT "capacity_reservations_positive_units" CHECK ("units" > 0),
  CONSTRAINT "capacity_reservations_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "capacity_reservations_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "capacity_reservations_product_id_service_date_departure_local_time_status_idx"
  ON "capacity_reservations"("product_id", "service_date", "departure_local_time", "status");

CREATE TABLE "capacity_reservation_events" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "booking_id" UUID NOT NULL,
  "status" "capacity_reservation_status" NOT NULL,
  "actor_id" UUID NOT NULL,
  "reason" VARCHAR(500),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "capacity_reservation_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "capacity_reservation_events_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "capacity_reservations"("booking_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "capacity_reservation_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "capacity_reservation_events_booking_id_created_at_idx"
  ON "capacity_reservation_events"("booking_id", "created_at");
