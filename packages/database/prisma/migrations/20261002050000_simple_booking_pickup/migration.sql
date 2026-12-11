ALTER TABLE "bookings"
  ADD COLUMN "business_rules_version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "pickup_hotel_name" VARCHAR(200);
-- Keep the original relationships and historical records; new bookings use typed names.
UPDATE "bookings" b SET "pickup_hotel_name" = COALESCE(h.name, s.name)
  FROM "bookings" original
  LEFT JOIN "hotels" h ON h.id = original.hotel_id
  LEFT JOIN "hotel_suggestions" s ON s.id = original.hotel_suggestion_id
  WHERE b.id = original.id AND (h.name IS NOT NULL OR s.name IS NOT NULL);
