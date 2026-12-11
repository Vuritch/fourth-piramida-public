CREATE TYPE "product_service_mode" AS ENUM ('DATE_ONLY', 'SCHEDULED');
CREATE TYPE "product_capacity_mode" AS ENUM ('UNLIMITED', 'GUESTS', 'VEHICLES', 'GROUPS', 'RESOURCE');
CREATE TYPE "product_date_override_state" AS ENUM ('OPEN', 'BLOCKED', 'ON_REQUEST');

CREATE TABLE "product_availability_policies" (
  "product_id" UUID NOT NULL,
  "service_mode" "product_service_mode" NOT NULL DEFAULT 'DATE_ONLY',
  "time_zone" VARCHAR(64) NOT NULL DEFAULT 'Africa/Cairo',
  "local_start_time" VARCHAR(5) NOT NULL DEFAULT '09:00',
  "min_lead_minutes" INTEGER NOT NULL DEFAULT 0,
  "max_advance_days" INTEGER,
  "on_request_default" BOOLEAN NOT NULL DEFAULT false,
  "is_suspended" BOOLEAN NOT NULL DEFAULT false,
  "capacity_mode" "product_capacity_mode" NOT NULL DEFAULT 'UNLIMITED',
  "default_capacity" INTEGER,
  "few_left_threshold" INTEGER NOT NULL DEFAULT 3,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_availability_policies_pkey" PRIMARY KEY ("product_id"),
  CONSTRAINT "product_availability_policies_values_check" CHECK (
    "local_start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    AND length(trim("time_zone")) > 0
    AND "min_lead_minutes" >= 0
    AND ("max_advance_days" IS NULL OR "max_advance_days" >= 1)
    AND "few_left_threshold" >= 1
    AND (("capacity_mode" = 'UNLIMITED' AND "default_capacity" IS NULL)
      OR ("capacity_mode" <> 'UNLIMITED' AND "default_capacity" > 0))
  )
);
ALTER TABLE "product_availability_policies"
  ADD CONSTRAINT "product_availability_policies_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "product_operating_seasons" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "start_date" DATE NOT NULL,
  "end_date" DATE NOT NULL,
  "weekdays" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_operating_seasons_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_operating_seasons_dates_check" CHECK ("end_date" >= "start_date"),
  CONSTRAINT "product_operating_seasons_weekdays_check"
    CHECK (cardinality("weekdays") > 0 AND "weekdays" <@ ARRAY[0,1,2,3,4,5,6]::INTEGER[])
);
CREATE INDEX "product_operating_seasons_product_id_start_date_end_date_idx"
  ON "product_operating_seasons"("product_id", "start_date", "end_date");
ALTER TABLE "product_operating_seasons"
  ADD CONSTRAINT "product_operating_seasons_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "product_date_overrides" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "service_date" DATE NOT NULL,
  "state" "product_date_override_state" NOT NULL,
  "capacity_limit" INTEGER,
  "reason" VARCHAR(500),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_date_overrides_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_date_overrides_capacity_check"
    CHECK ("capacity_limit" IS NULL OR "capacity_limit" > 0)
);
CREATE UNIQUE INDEX "product_date_overrides_product_id_service_date_key"
  ON "product_date_overrides"("product_id", "service_date");
CREATE INDEX "product_date_overrides_product_id_state_idx"
  ON "product_date_overrides"("product_id", "state");
ALTER TABLE "product_date_overrides"
  ADD CONSTRAINT "product_date_overrides_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "product_departure_rules" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "start_date" DATE NOT NULL,
  "end_date" DATE NOT NULL,
  "weekdays" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  "local_time" VARCHAR(5) NOT NULL,
  "capacity_limit" INTEGER,
  "on_request" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_departure_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_departure_rules_dates_check" CHECK ("end_date" >= "start_date"),
  CONSTRAINT "product_departure_rules_weekdays_check"
    CHECK (cardinality("weekdays") > 0 AND "weekdays" <@ ARRAY[0,1,2,3,4,5,6]::INTEGER[]),
  CONSTRAINT "product_departure_rules_time_check"
    CHECK ("local_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  CONSTRAINT "product_departure_rules_capacity_check"
    CHECK ("capacity_limit" IS NULL OR "capacity_limit" > 0)
);
CREATE INDEX "product_departure_rules_product_id_start_date_end_date_idx"
  ON "product_departure_rules"("product_id", "start_date", "end_date");
ALTER TABLE "product_departure_rules"
  ADD CONSTRAINT "product_departure_rules_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
