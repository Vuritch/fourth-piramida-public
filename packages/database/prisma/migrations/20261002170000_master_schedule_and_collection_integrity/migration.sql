ALTER TYPE "product_date_override_state" ADD VALUE IF NOT EXISTS 'CANCELLED';
ALTER TABLE "product_departure_rules" ALTER COLUMN "end_date" DROP NOT NULL;

-- Preserve the meaning of collections that predate the explicit collector selector.
UPDATE "bookings" b SET "customer_collection_mode" = 'FOURTH_PIRAMIDA'
WHERE "customer_collection_mode" = 'PARTNER'
  AND (b."expected_fp_collection_amount" > 0 OR EXISTS
    (SELECT 1 FROM "booking_customer_collections" c WHERE c."booking_id" = b."id" AND c."collector" = 'FOURTH_PIRAMIDA'));
UPDATE "products" p SET "guide_language_mode" = 'REQUIRED'
WHERE "guide_language_mode" = 'NONE' AND EXISTS (SELECT 1 FROM "guide_assignments" a WHERE a."product_id" = p."id");
UPDATE "product_document_requirements" SET "adult_requirement" = 'OPTIONAL'
WHERE "scope" = 'PASSENGER' AND "is_required" = false AND "adult_requirement" = 'REQUIRED'
  AND "child_requirement" = 'OPTIONAL' AND "infant_requirement" = 'NOT_REQUIRED';
