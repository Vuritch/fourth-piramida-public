CREATE TABLE "booking_reference_counters" (
  "year" INTEGER PRIMARY KEY,
  "value" BIGINT NOT NULL CHECK ("value" >= 0)
);
-- Existing references remain unchanged. Continue each year's largest existing number.
INSERT INTO "booking_reference_counters" ("year", "value")
SELECT substring("official_reference" from '^FP-([0-9]{4})-')::integer,
       max(substring("official_reference" from '^FP-[0-9]{4}-([0-9]{1,18})$')::bigint)
FROM "bookings" WHERE "official_reference" ~ '^FP-[0-9]{4}-[0-9]{1,18}$'
GROUP BY substring("official_reference" from '^FP-([0-9]{4})-')::integer;
