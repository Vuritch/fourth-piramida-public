CREATE TYPE "hotel_status" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');
CREATE TYPE "hotel_suggestion_status" AS ENUM (
  'PENDING', 'APPROVED_NEW', 'MERGED_EXISTING', 'REJECTED', 'BOOKING_ONLY'
);
CREATE TABLE "hotels" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "name" VARCHAR(200) NOT NULL,
  "area" VARCHAR(160) NOT NULL,
  "location_notes" VARCHAR(1000),
  "pickup_notes" VARCHAR(1000),
  "status" "hotel_status" NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "hotels_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "hotels_status_area_name_idx" ON "hotels"("status", "area", "name");
CREATE TABLE "hotel_translations" (
  "hotel_id" UUID NOT NULL,
  "locale" VARCHAR(5) NOT NULL,
  "display_name" VARCHAR(200) NOT NULL,
  "pickup_notes" VARCHAR(1000),
  CONSTRAINT "hotel_translations_pkey" PRIMARY KEY ("hotel_id", "locale")
);
ALTER TABLE "hotel_translations" ADD CONSTRAINT "hotel_translations_hotel_id_fkey"
  FOREIGN KEY ("hotel_id") REFERENCES "hotels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "hotel_suggestions" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "partner_company_id" UUID NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "area" VARCHAR(160) NOT NULL,
  "location_notes" VARCHAR(1000),
  "status" "hotel_suggestion_status" NOT NULL DEFAULT 'PENDING',
  "resolved_hotel_id" UUID,
  "resolution_note" VARCHAR(1000),
  "created_by_user_id" UUID NOT NULL,
  "resolved_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolved_at" TIMESTAMPTZ(3),
  CONSTRAINT "hotel_suggestions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hotel_suggestions_resolution_check" CHECK (
    ("status" = 'PENDING' AND "resolved_at" IS NULL AND "resolved_by_user_id" IS NULL AND "resolved_hotel_id" IS NULL)
    OR ("status" <> 'PENDING' AND "resolved_at" IS NOT NULL AND "resolved_by_user_id" IS NOT NULL)
  )
);
CREATE INDEX "hotel_suggestions_status_created_idx" ON "hotel_suggestions"("status", "created_at");
CREATE INDEX "hotel_suggestions_partner_created_idx" ON "hotel_suggestions"("partner_company_id", "created_at");
ALTER TABLE "hotel_suggestions" ADD CONSTRAINT "hotel_suggestions_partner_company_id_fkey"
  FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hotel_suggestions" ADD CONSTRAINT "hotel_suggestions_resolved_hotel_id_fkey"
  FOREIGN KEY ("resolved_hotel_id") REFERENCES "hotels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hotel_suggestions" ADD CONSTRAINT "hotel_suggestions_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hotel_suggestions" ADD CONSTRAINT "hotel_suggestions_resolved_by_user_id_fkey"
  FOREIGN KEY ("resolved_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bookings" ADD COLUMN "hotel_id" UUID,
  ADD COLUMN "hotel_suggestion_id" UUID,
  ADD COLUMN "room_number" VARCHAR(100),
  ADD COLUMN "pickup_notes" VARCHAR(1000);
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_hotel_choice_check"
  CHECK ("hotel_id" IS NULL OR "hotel_suggestion_id" IS NULL);
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_hotel_id_fkey"
  FOREIGN KEY ("hotel_id") REFERENCES "hotels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_hotel_suggestion_id_fkey"
  FOREIGN KEY ("hotel_suggestion_id") REFERENCES "hotel_suggestions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
