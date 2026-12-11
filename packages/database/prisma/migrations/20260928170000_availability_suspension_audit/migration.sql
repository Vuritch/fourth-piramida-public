CREATE TABLE "product_availability_suspension_events" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "is_suspended" BOOLEAN NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "actor_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_availability_suspension_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_availability_suspension_events_reason_check" CHECK (length(trim("reason")) >= 5)
);
CREATE INDEX "product_availability_suspension_events_product_id_created_at_idx"
  ON "product_availability_suspension_events"("product_id", "created_at");
CREATE INDEX "product_availability_suspension_events_actor_id_created_at_idx"
  ON "product_availability_suspension_events"("actor_id", "created_at");
ALTER TABLE "product_availability_suspension_events"
  ADD CONSTRAINT "product_availability_suspension_events_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_availability_suspension_events"
  ADD CONSTRAINT "product_availability_suspension_events_actor_id_fkey"
  FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
