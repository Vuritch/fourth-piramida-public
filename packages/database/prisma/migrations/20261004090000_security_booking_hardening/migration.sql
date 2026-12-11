CREATE TABLE "product_image_uploads" (
  "file_name" VARCHAR(60) PRIMARY KEY,
  "byte_size" INTEGER NOT NULL CHECK ("byte_size" > 0 AND "byte_size" <= 10485760),
  "created_by_user_id" UUID NOT NULL REFERENCES "user"("id") ON DELETE RESTRICT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "attached_at" TIMESTAMPTZ(3),
  CHECK ("file_name" ~ '^fp_[0-9a-f-]{36}\.webp$')
);
CREATE INDEX "product_image_uploads_attached_at_created_at_idx" ON "product_image_uploads"("attached_at", "created_at");
CREATE INDEX "product_image_uploads_created_by_user_id_idx" ON "product_image_uploads"("created_by_user_id");
ALTER TABLE "products" ADD CONSTRAINT "products_guide_language_mode_check" CHECK ("guide_language_mode" IN ('NONE', 'REQUIRED')) NOT VALID;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_customer_collection_mode_check" CHECK ("customer_collection_mode" IN ('PARTNER', 'FOURTH_PIRAMIDA')) NOT VALID;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_readiness_status_check" CHECK ("readiness_status" IN ('PENDING', 'NOT_READY', 'READY', 'READY_WITH_WAIVER')) NOT VALID;
ALTER TABLE "products" VALIDATE CONSTRAINT "products_guide_language_mode_check";
ALTER TABLE "bookings" VALIDATE CONSTRAINT "bookings_customer_collection_mode_check";
ALTER TABLE "bookings" VALIDATE CONSTRAINT "bookings_readiness_status_check";
