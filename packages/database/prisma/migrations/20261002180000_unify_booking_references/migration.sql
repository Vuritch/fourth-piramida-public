-- Drop the check constraint that prevented DRAFT bookings from having an officialReference
ALTER TABLE "bookings" DROP CONSTRAINT IF EXISTS "bookings_draft_reference_check";

-- Ensure booking_reference_counters table exists
CREATE TABLE IF NOT EXISTS "booking_reference_counters" (
  "year" INTEGER PRIMARY KEY,
  "value" BIGINT NOT NULL CHECK ("value" >= 0)
);

-- Backfill any existing bookings that have NULL official_reference using the current year's sequence
DO $$
DECLARE
  rec RECORD;
  cur_year INTEGER := EXTRACT(YEAR FROM (now() AT TIME ZONE 'Africa/Cairo'))::INTEGER;
  seq_val BIGINT;
BEGIN
  -- Ensure row exists for current year
  INSERT INTO "booking_reference_counters" ("year", "value")
  VALUES (cur_year, 0)
  ON CONFLICT ("year") DO NOTHING;

  -- Get current maximum counter value for current year
  SELECT COALESCE(MAX("value"), 0) INTO seq_val
  FROM "booking_reference_counters"
  WHERE "year" = cur_year;

  IF seq_val IS NULL THEN
    seq_val := 0;
  END IF;

  -- Loop through all bookings with NULL official_reference in deterministic order
  FOR rec IN (
    SELECT "id"
    FROM "bookings"
    WHERE "official_reference" IS NULL
    ORDER BY "created_at" ASC, "id" ASC
  ) LOOP
    seq_val := seq_val + 1;
    UPDATE "bookings"
    SET "official_reference" = 'FP-' || cur_year || '-' || seq_val
    WHERE "id" = rec."id";
  END LOOP;

  -- Save back the updated counter
  UPDATE "booking_reference_counters"
  SET "value" = seq_val
  WHERE "year" = cur_year;
END $$;
