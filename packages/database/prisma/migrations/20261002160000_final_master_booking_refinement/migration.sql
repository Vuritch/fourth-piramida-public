-- Safely backfill pickup_hotel_name from hotels, hotel_suggestions, or custom_pickup_location where necessary
UPDATE "bookings"
SET "pickup_hotel_name" = "hotels"."name"
FROM "hotels"
WHERE "bookings"."hotel_id" = "hotels"."id"
  AND ("bookings"."pickup_hotel_name" IS NULL OR "bookings"."pickup_hotel_name" = '');

UPDATE "bookings"
SET "pickup_hotel_name" = "hotel_suggestions"."name"
FROM "hotel_suggestions"
WHERE "bookings"."hotel_suggestion_id" = "hotel_suggestions"."id"
  AND ("bookings"."pickup_hotel_name" IS NULL OR "bookings"."pickup_hotel_name" = '');

UPDATE "bookings"
SET "pickup_hotel_name" = "custom_pickup_location"
WHERE ("bookings"."pickup_hotel_name" IS NULL OR "bookings"."pickup_hotel_name" = '')
  AND "custom_pickup_location" IS NOT NULL
  AND "custom_pickup_location" <> '';

-- Drop foreign keys on bookings
ALTER TABLE "bookings" DROP CONSTRAINT IF EXISTS "bookings_hotel_id_fkey";
ALTER TABLE "bookings" DROP CONSTRAINT IF EXISTS "bookings_hotel_suggestion_id_fkey";

-- Drop columns on bookings
ALTER TABLE "bookings" DROP COLUMN IF EXISTS "hotel_id";
ALTER TABLE "bookings" DROP COLUMN IF EXISTS "hotel_suggestion_id";
ALTER TABLE "bookings" DROP COLUMN IF EXISTS "pickup_mode";
ALTER TABLE "bookings" DROP COLUMN IF EXISTS "custom_pickup_location";
ALTER TABLE "bookings" DROP COLUMN IF EXISTS "pickup_meeting_point";
ALTER TABLE "bookings" DROP COLUMN IF EXISTS "pickup_notes";

-- Add customer_collection_mode to bookings
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "customer_collection_mode" VARCHAR(20) NOT NULL DEFAULT 'PARTNER';

-- Add WITHDRAWN to booking_approval_status enum
ALTER TYPE "booking_approval_status" ADD VALUE IF NOT EXISTS 'WITHDRAWN';

-- Drop foreign keys and tables for hotels & pickup configs
ALTER TABLE "hotel_translations" DROP CONSTRAINT IF EXISTS "hotel_translations_hotel_id_fkey";
ALTER TABLE "hotel_suggestions" DROP CONSTRAINT IF EXISTS "hotel_suggestions_partner_company_id_fkey";
ALTER TABLE "hotel_suggestions" DROP CONSTRAINT IF EXISTS "hotel_suggestions_resolved_hotel_id_fkey";
ALTER TABLE "hotel_suggestions" DROP CONSTRAINT IF EXISTS "hotel_suggestions_created_by_user_id_fkey";
ALTER TABLE "hotel_suggestions" DROP CONSTRAINT IF EXISTS "hotel_suggestions_resolved_by_user_id_fkey";
ALTER TABLE "product_pickup_mode_configs" DROP CONSTRAINT IF EXISTS "product_pickup_mode_configs_product_id_fkey";

DROP TABLE IF EXISTS "hotel_translations";
DROP TABLE IF EXISTS "hotel_suggestions";
DROP TABLE IF EXISTS "hotels";
DROP TABLE IF EXISTS "product_pickup_mode_configs";

DROP TYPE IF EXISTS "hotel_suggestion_status";
DROP TYPE IF EXISTS "hotel_status";
DROP TYPE IF EXISTS "product_pickup_mode";

-- Product cleanup: drop internal_notes, add guide_language_mode
ALTER TABLE "products" DROP COLUMN IF EXISTS "internal_notes";
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "guide_language_mode" VARCHAR(20) NOT NULL DEFAULT 'NONE';

-- Product translations cleanup: drop full_description, what_to_bring, important_information
ALTER TABLE "product_translations" DROP COLUMN IF EXISTS "full_description";
ALTER TABLE "product_translations" DROP COLUMN IF EXISTS "what_to_bring";
ALTER TABLE "product_translations" DROP COLUMN IF EXISTS "important_information";

-- Product operating seasons: make end_date nullable
ALTER TABLE "product_operating_seasons" ALTER COLUMN "end_date" DROP NOT NULL;

-- Guides cleanup: drop max_guests
ALTER TABLE "guides" DROP COLUMN IF EXISTS "max_guests";
ALTER TABLE "guide_assignments" DROP COLUMN IF EXISTS "max_guests";

-- Product document requirements: add adult, child, infant requirement levels
DO $$ BEGIN
  CREATE TYPE "product_document_requirement_level" AS ENUM ('REQUIRED', 'OPTIONAL', 'NOT_REQUIRED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "product_document_requirements" ADD COLUMN IF NOT EXISTS "adult_requirement" "product_document_requirement_level" NOT NULL DEFAULT 'REQUIRED';
ALTER TABLE "product_document_requirements" ADD COLUMN IF NOT EXISTS "child_requirement" "product_document_requirement_level" NOT NULL DEFAULT 'OPTIONAL';
ALTER TABLE "product_document_requirements" ADD COLUMN IF NOT EXISTS "infant_requirement" "product_document_requirement_level" NOT NULL DEFAULT 'NOT_REQUIRED';

-- Backfill document requirement levels from is_required
UPDATE "product_document_requirements"
SET "adult_requirement" = 'REQUIRED', "child_requirement" = 'REQUIRED', "infant_requirement" = 'REQUIRED'
WHERE "is_required" = true AND "scope" = 'PASSENGER';

-- Add CANCELLED to product_departure_exception_state
ALTER TYPE "product_departure_exception_state" ADD VALUE IF NOT EXISTS 'CANCELLED';

-- Platform date stop sells table
CREATE TABLE IF NOT EXISTS "platform_date_stop_sells" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "service_date" DATE NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "actor_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "platform_date_stop_sells_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "platform_date_stop_sells_service_date_key" UNIQUE ("service_date"),
  CONSTRAINT "platform_date_stop_sells_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "platform_date_stop_sells_service_date_idx" ON "platform_date_stop_sells"("service_date");
