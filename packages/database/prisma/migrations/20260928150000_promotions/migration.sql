CREATE TYPE "promotion_discount_kind" AS ENUM ('PERCENTAGE', 'FIXED');

CREATE TABLE "promotions" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "code" VARCHAR(50) NOT NULL,
  "name" VARCHAR(160) NOT NULL,
  "discount_kind" "promotion_discount_kind" NOT NULL,
  "discount_value" DECIMAL(12,2) NOT NULL,
  "currency_code" CHAR(3) NOT NULL DEFAULT 'USD',
  "valid_from" TIMESTAMPTZ(3) NOT NULL,
  "valid_to" TIMESTAMPTZ(3) NOT NULL,
  "service_from" DATE,
  "service_to" DATE,
  "min_b2b_amount" DECIMAL(12,2),
  "min_passenger_count" INTEGER,
  "early_booking_min_days" INTEGER,
  "usage_limit" INTEGER,
  "partner_usage_limit" INTEGER,
  "allow_stacking" BOOLEAN NOT NULL DEFAULT false,
  "applies_to_addons" BOOLEAN NOT NULL DEFAULT false,
  "is_enabled" BOOLEAN NOT NULL DEFAULT false,
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "promotions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "promotions_period_check" CHECK ("valid_to" > "valid_from"),
  CONSTRAINT "promotions_service_period_check"
    CHECK ("service_from" IS NULL OR "service_to" IS NULL OR "service_to" >= "service_from"),
  CONSTRAINT "promotions_value_check" CHECK (
    ("discount_kind" = 'PERCENTAGE' AND "discount_value" > 0 AND "discount_value" <= 100)
    OR ("discount_kind" = 'FIXED' AND "discount_value" > 0)
  ),
  CONSTRAINT "promotions_currency_check" CHECK ("currency_code" = 'USD'),
  CONSTRAINT "promotions_threshold_check" CHECK (
    ("min_b2b_amount" IS NULL OR "min_b2b_amount" >= 0)
    AND ("min_passenger_count" IS NULL OR "min_passenger_count" >= 1)
    AND ("early_booking_min_days" IS NULL OR "early_booking_min_days" >= 0)
    AND ("usage_limit" IS NULL OR "usage_limit" >= 1)
    AND ("partner_usage_limit" IS NULL OR "partner_usage_limit" >= 1)
  )
);

CREATE UNIQUE INDEX "promotions_code_key" ON "promotions"("code");
CREATE INDEX "promotions_is_enabled_valid_from_valid_to_idx"
  ON "promotions"("is_enabled", "valid_from", "valid_to");
CREATE INDEX "promotions_created_by_user_id_created_at_idx"
  ON "promotions"("created_by_user_id", "created_at");
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "promotion_products" (
  "promotion_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  CONSTRAINT "promotion_products_pkey" PRIMARY KEY ("promotion_id", "product_id")
);
CREATE INDEX "promotion_products_product_id_idx" ON "promotion_products"("product_id");
ALTER TABLE "promotion_products" ADD CONSTRAINT "promotion_products_promotion_id_fkey"
  FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "promotion_products" ADD CONSTRAINT "promotion_products_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "promotion_categories" (
  "promotion_id" UUID NOT NULL,
  "category_id" UUID NOT NULL,
  CONSTRAINT "promotion_categories_pkey" PRIMARY KEY ("promotion_id", "category_id")
);
CREATE INDEX "promotion_categories_category_id_idx" ON "promotion_categories"("category_id");
ALTER TABLE "promotion_categories" ADD CONSTRAINT "promotion_categories_promotion_id_fkey"
  FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "promotion_categories" ADD CONSTRAINT "promotion_categories_category_id_fkey"
  FOREIGN KEY ("category_id") REFERENCES "product_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
