-- Product content is stored per locale, leaving stable product and category
-- identifiers untouched. Existing names become English fallback translations.

ALTER TABLE "products"
  ADD COLUMN "duration_minutes" INTEGER;

ALTER TABLE "products"
  ADD CONSTRAINT "products_duration_minutes_check"
  CHECK ("duration_minutes" IS NULL OR "duration_minutes" > 0);

CREATE TABLE "product_category_translations" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "category_id" UUID NOT NULL,
  "locale" VARCHAR(10) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_category_translations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_category_translations_locale_check"
    CHECK ("locale" ~ '^[a-z]{2}(-[A-Z]{2})?$')
);

CREATE UNIQUE INDEX "product_category_translations_category_id_locale_key"
  ON "product_category_translations"("category_id", "locale");
CREATE INDEX "product_category_translations_locale_idx"
  ON "product_category_translations"("locale");

ALTER TABLE "product_category_translations"
  ADD CONSTRAINT "product_category_translations_category_id_fkey"
  FOREIGN KEY ("category_id") REFERENCES "product_categories"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "product_translations" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "locale" VARCHAR(10) NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "short_description" VARCHAR(500),
  "full_description" TEXT,
  "highlights" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "included" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "not_included" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "what_to_bring" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "important_information" TEXT,
  "pickup_information" TEXT,
  "cancellation_copy" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_translations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_translations_locale_check"
    CHECK ("locale" ~ '^[a-z]{2}(-[A-Z]{2})?$')
);

CREATE UNIQUE INDEX "product_translations_product_id_locale_key"
  ON "product_translations"("product_id", "locale");
CREATE INDEX "product_translations_locale_idx"
  ON "product_translations"("locale");

ALTER TABLE "product_translations"
  ADD CONSTRAINT "product_translations_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "product_category_translations"
  ("category_id", "locale", "name")
SELECT "id", 'en', "name" FROM "product_categories";

INSERT INTO "product_translations"
  ("product_id", "locale", "name")
SELECT "id", 'en', "name" FROM "products";
