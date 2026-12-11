CREATE TABLE "product_access_schedules" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "effect" VARCHAR(10) NOT NULL CHECK ("effect" IN ('ALLOW', 'DENY')),
  "schedule_type" VARCHAR(20) NOT NULL DEFAULT 'EVERY_DAY' CHECK ("schedule_type" IN ('EVERY_DAY', 'WEEKLY', 'SPECIFIC_DATES')),
  "weekdays" INTEGER[] NOT NULL DEFAULT '{}',
  "dates" TEXT[] NOT NULL DEFAULT '{}',
  "extra_dates" TEXT[] NOT NULL DEFAULT '{}',
  "start_date" DATE,
  "end_date" DATE,
  CONSTRAINT "product_access_schedules_pkey" PRIMARY KEY ("id"),
  CHECK ("start_date" IS NULL OR "end_date" IS NULL OR "start_date" <= "end_date"),
  CHECK ("weekdays" <@ ARRAY[0,1,2,3,4,5,6])
);
CREATE INDEX "product_access_schedules_product_id_idx" ON "product_access_schedules"("product_id");
ALTER TABLE "product_access_rules" ADD COLUMN "schedule_id" UUID;
INSERT INTO "product_access_schedules" ("id", "product_id", "effect", "start_date", "end_date")
  SELECT "id", "product_id", "effect", "start_date", "end_date" FROM "product_access_rules";
UPDATE "product_access_rules" SET "schedule_id" = "id";
ALTER TABLE "product_access_rules" ADD CONSTRAINT "product_access_rules_schedule_id_fkey"
  FOREIGN KEY ("schedule_id") REFERENCES "product_access_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "product_access_rules_schedule_id_idx" ON "product_access_rules"("schedule_id");
UPDATE "products" SET "guide_language_mode" = 'NONE' WHERE "guide_language_mode" <> 'NONE';
