-- Additive language-only recurrence; existing assignments and booking snapshots are untouched.
CREATE TABLE "product_guide_schedule_rules" (
  "product_id" UUID NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  "language_code" VARCHAR(20) NOT NULL,
  "weekday" SMALLINT NOT NULL CHECK ("weekday" BETWEEN 0 AND 6),
  "departure_local_time" VARCHAR(5) NOT NULL CHECK ("departure_local_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  "start_date" DATE NOT NULL,
  "excluded_ranges" JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof("excluded_ranges") = 'array'),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("product_id", "language_code", "weekday", "departure_local_time")
);
