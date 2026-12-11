CREATE TYPE "passenger_field_mode" AS ENUM ('DISABLED', 'OPTIONAL', 'REQUIRED');

ALTER TABLE "products"
  ADD COLUMN "passenger_name_mode" "passenger_field_mode" NOT NULL DEFAULT 'DISABLED',
  ADD COLUMN "nationality_mode" "passenger_field_mode" NOT NULL DEFAULT 'DISABLED',
  ADD COLUMN "birth_date_mode" "passenger_field_mode" NOT NULL DEFAULT 'DISABLED',
  ADD COLUMN "identity_number_mode" "passenger_field_mode" NOT NULL DEFAULT 'DISABLED',
  ADD COLUMN "identity_expiry_mode" "passenger_field_mode" NOT NULL DEFAULT 'DISABLED';

ALTER TABLE "bookings" ADD COLUMN "passengers" JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_passengers_array_check"
  CHECK (jsonb_typeof("passengers") = 'array' AND jsonb_array_length("passengers") <= 100);

CREATE TABLE "product_passenger_policy_events" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "before" JSONB NOT NULL,
  "after" JSONB NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_passenger_policy_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_passenger_policy_events_product_id_fkey"
    FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "product_passenger_policy_events_product_id_created_at_idx"
  ON "product_passenger_policy_events"("product_id", "created_at");

CREATE OR REPLACE FUNCTION "protect_product_passenger_policy_events"() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Passenger field policy events are immutable.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "product_passenger_policy_events_immutable"
  BEFORE UPDATE OR DELETE ON "product_passenger_policy_events"
  FOR EACH ROW EXECUTE FUNCTION "protect_product_passenger_policy_events"();
