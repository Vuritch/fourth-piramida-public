-- Phase 06B2: versioned partner-specific USD price overrides.
--
-- Overrides never mutate ProductBasePrice.
-- Only one current override may exist for each
-- partner + product + charge unit.

CREATE TABLE "partner_product_price_overrides" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "partner_company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "charge_unit" "product_price_charge_unit" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL DEFAULT 'USD',
    "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_to" TIMESTAMPTZ(3),
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_product_price_overrides_pkey"
        PRIMARY KEY ("id"),
    CONSTRAINT "partner_product_price_overrides_amount_check"
        CHECK ("amount" >= 0),
    CONSTRAINT "partner_product_price_overrides_currency_check"
        CHECK ("currency_code" = 'USD'),
    CONSTRAINT "partner_product_price_overrides_effective_range_check"
        CHECK (
            "effective_to" IS NULL
            OR "effective_to" > "effective_from"
        )
);

CREATE UNIQUE INDEX "partner_product_price_overrides_current_key"
    ON "partner_product_price_overrides"(
        "partner_company_id",
        "product_id",
        "charge_unit"
    )
    WHERE "effective_to" IS NULL;

CREATE INDEX "partner_product_price_overrides_product_partner_charge_effective_idx"
    ON "partner_product_price_overrides"(
        "product_id",
        "partner_company_id",
        "charge_unit",
        "effective_from"
    );

CREATE INDEX "partner_product_price_overrides_partner_product_idx"
    ON "partner_product_price_overrides"(
        "partner_company_id",
        "product_id"
    );

CREATE INDEX "partner_product_price_overrides_created_by_created_at_idx"
    ON "partner_product_price_overrides"(
        "created_by_user_id",
        "created_at"
    );

ALTER TABLE "partner_product_price_overrides"
    ADD CONSTRAINT "partner_product_price_overrides_partner_company_id_fkey"
    FOREIGN KEY ("partner_company_id")
    REFERENCES "partner_companies"("id")
    ON DELETE RESTRICT
    ON UPDATE CASCADE;

ALTER TABLE "partner_product_price_overrides"
    ADD CONSTRAINT "partner_product_price_overrides_product_id_fkey"
    FOREIGN KEY ("product_id")
    REFERENCES "products"("id")
    ON DELETE RESTRICT
    ON UPDATE CASCADE;

ALTER TABLE "partner_product_price_overrides"
    ADD CONSTRAINT "partner_product_price_overrides_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id")
    REFERENCES "user"("id")
    ON DELETE RESTRICT
    ON UPDATE CASCADE;
