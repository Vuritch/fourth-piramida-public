CREATE TYPE "product_pickup_mode" AS ENUM (
  'HOTEL_PICKUP', 'MEETING_POINT', 'NO_PICKUP', 'PRIVATE_TRANSFER', 'CUSTOM_LOCATION'
);
CREATE TABLE "product_pickup_mode_configs" (
  "product_id" UUID NOT NULL,
  "mode" "product_pickup_mode" NOT NULL,
  "instructions" VARCHAR(1000),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_pickup_mode_configs_pkey" PRIMARY KEY ("product_id", "mode")
);
CREATE INDEX "product_pickup_mode_configs_product_active_order_idx"
  ON "product_pickup_mode_configs"("product_id", "is_active", "sort_order");
ALTER TABLE "product_pickup_mode_configs" ADD CONSTRAINT "product_pickup_mode_configs_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bookings" ADD COLUMN "pickup_mode" "product_pickup_mode",
  ADD COLUMN "custom_pickup_location" VARCHAR(500);
