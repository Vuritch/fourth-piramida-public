CREATE TABLE "product_stop_sell_events" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "service_date" DATE NOT NULL,
  "local_time" VARCHAR(5),
  "is_stopped" BOOLEAN NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "actor_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_stop_sell_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_stop_sell_events_time_check" CHECK (
    "local_time" IS NULL OR "local_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  ),
  CONSTRAINT "product_stop_sell_events_reason_check" CHECK (length(trim("reason")) >= 5)
);
CREATE INDEX "product_stop_sell_events_product_date_time_idx"
  ON "product_stop_sell_events"("product_id", "service_date", "local_time", "created_at");
CREATE INDEX "product_stop_sell_events_actor_created_idx"
  ON "product_stop_sell_events"("actor_id", "created_at");
ALTER TABLE "product_stop_sell_events" ADD CONSTRAINT "product_stop_sell_events_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_stop_sell_events" ADD CONSTRAINT "product_stop_sell_events_actor_id_fkey"
  FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
