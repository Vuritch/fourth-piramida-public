-- Phase 06B1: versioned USD base pricing.
--
-- Price amounts are versioned instead of overwritten.
-- Only one current row (effective_to IS NULL) may exist per
-- product + charge unit.

CREATE TYPE "product_price_charge_unit" AS ENUM (
    'ADULT',
    'CHILD',
    'INFANT',
    'UNIT'
);

CREATE TABLE "product_base_prices" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "product_id" UUID NOT NULL,
    "charge_unit" "product_price_charge_unit" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL DEFAULT 'USD',
    "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_to" TIMESTAMPTZ(3),
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_base_prices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_base_prices_amount_check"
        CHECK ("amount" >= 0),
    CONSTRAINT "product_base_prices_currency_check"
        CHECK ("currency_code" = 'USD'),
    CONSTRAINT "product_base_prices_effective_range_check"
        CHECK (
            "effective_to" IS NULL
            OR "effective_to" > "effective_from"
        )
);

CREATE UNIQUE INDEX "product_base_prices_current_product_charge_unit_key"
    ON "product_base_prices"("product_id", "charge_unit")
    WHERE "effective_to" IS NULL;

CREATE INDEX "product_base_prices_product_id_charge_unit_effective_from_idx"
    ON "product_base_prices"(
        "product_id",
        "charge_unit",
        "effective_from"
    );

CREATE INDEX "product_base_prices_created_by_user_id_created_at_idx"
    ON "product_base_prices"(
        "created_by_user_id",
        "created_at"
    );

ALTER TABLE "product_base_prices"
    ADD CONSTRAINT "product_base_prices_product_id_fkey"
    FOREIGN KEY ("product_id")
    REFERENCES "products"("id")
    ON DELETE RESTRICT
    ON UPDATE CASCADE;

ALTER TABLE "product_base_prices"
    ADD CONSTRAINT "product_base_prices_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id")
    REFERENCES "user"("id")
    ON DELETE RESTRICT
    ON UPDATE CASCADE;
