CREATE TYPE "product_age_band_code" AS ENUM ('INFANT', 'CHILD', 'ADULT');

CREATE TABLE "product_age_bands" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "code" "product_age_band_code" NOT NULL,
  "min_age_years" INTEGER NOT NULL,
  "max_age_years" INTEGER,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_age_bands_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_age_bands_range_check"
    CHECK (
      "min_age_years" >= 0
      AND ("max_age_years" IS NULL OR "max_age_years" >= "min_age_years")
    )
);

CREATE UNIQUE INDEX "product_age_bands_product_id_code_key"
  ON "product_age_bands"("product_id", "code");

ALTER TABLE "product_age_bands"
  ADD CONSTRAINT "product_age_bands_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
