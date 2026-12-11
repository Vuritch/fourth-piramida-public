ALTER TABLE "products" ADD COLUMN "guest_language_codes" TEXT[] NOT NULL DEFAULT ARRAY['en']::TEXT[];
CREATE TABLE "guides" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(), "name" VARCHAR(200) NOT NULL,
  "contact" VARCHAR(200), "language_codes" TEXT[] NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true, "max_guests" INTEGER CHECK ("max_guests" > 0), "notes" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(), "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE TABLE "guide_absences" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(), "guide_id" UUID NOT NULL REFERENCES "guides"("id") ON DELETE RESTRICT,
  "starts_at" TIMESTAMPTZ(3) NOT NULL, "ends_at" TIMESTAMPTZ(3) NOT NULL,
  "reason" VARCHAR(1000) NOT NULL, CHECK ("ends_at" > "starts_at")
);
CREATE INDEX "guide_absences_guide_id_starts_at_ends_at_idx" ON "guide_absences"("guide_id", "starts_at", "ends_at");
CREATE TABLE "guide_assignments" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(), "product_id" UUID NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT,
  "service_date" DATE NOT NULL, "departure_local_time" VARCHAR(5) NOT NULL, "language_code" VARCHAR(20) NOT NULL,
  "guide_id" UUID NOT NULL REFERENCES "guides"("id") ON DELETE RESTRICT,
  "starts_at" TIMESTAMPTZ(3) NOT NULL, "ends_at" TIMESTAMPTZ(3) NOT NULL,
  "max_guests" INTEGER CHECK ("max_guests" > 0), CHECK ("ends_at" > "starts_at")
);
CREATE UNIQUE INDEX "guide_assignments_product_id_service_date_departure_local_tim_key" ON "guide_assignments"("product_id", "service_date", "departure_local_time", "language_code");
CREATE INDEX "guide_assignments_guide_id_starts_at_ends_at_idx" ON "guide_assignments"("guide_id", "starts_at", "ends_at");
ALTER TABLE "bookings" ADD COLUMN "guest_language_code" VARCHAR(20) NOT NULL DEFAULT 'en',
  ADD COLUMN "guide_assignment_id" UUID REFERENCES "guide_assignments"("id") ON DELETE RESTRICT;
