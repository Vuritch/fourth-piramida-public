CREATE TYPE "product_price_component_kind" AS ENUM (
  'PERSON', 'VEHICLE', 'GUEST_RANGE', 'FLAT'
);

CREATE TABLE "product_price_components" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "code" VARCHAR(50) NOT NULL,
  "label" VARCHAR(120) NOT NULL,
  "kind" "product_price_component_kind" NOT NULL,
  "min_guests" INTEGER,
  "max_guests" INTEGER,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_price_components_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_price_components_code_check"
    CHECK ("code" ~ '^[A-Z][A-Z0-9_-]{1,49}$'),
  CONSTRAINT "product_price_components_sort_order_check"
    CHECK ("sort_order" >= 0),
  CONSTRAINT "product_price_components_guest_range_check"
    CHECK (
      ("kind" = 'GUEST_RANGE' AND "min_guests" >= 1 AND "max_guests" >= "min_guests")
      OR ("kind" <> 'GUEST_RANGE' AND "min_guests" IS NULL AND "max_guests" IS NULL)
    )
);

CREATE UNIQUE INDEX "product_price_components_product_id_code_key"
  ON "product_price_components"("product_id", "code");
CREATE INDEX "product_price_components_product_id_is_active_sort_order_idx"
  ON "product_price_components"("product_id", "is_active", "sort_order");

ALTER TABLE "product_price_components"
  ADD CONSTRAINT "product_price_components_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "product_component_base_prices" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "component_id" UUID NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "currency_code" CHAR(3) NOT NULL DEFAULT 'USD',
  "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effective_to" TIMESTAMPTZ(3),
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_component_base_prices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_component_base_prices_amount_check" CHECK ("amount" >= 0),
  CONSTRAINT "product_component_base_prices_currency_check" CHECK ("currency_code" = 'USD'),
  CONSTRAINT "product_component_base_prices_range_check"
    CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from")
);

CREATE UNIQUE INDEX "product_component_base_prices_current_key"
  ON "product_component_base_prices"("component_id") WHERE "effective_to" IS NULL;
CREATE INDEX "product_component_base_prices_component_id_effective_from_idx"
  ON "product_component_base_prices"("component_id", "effective_from");
CREATE INDEX "product_component_base_prices_created_by_user_id_created_at_idx"
  ON "product_component_base_prices"("created_by_user_id", "created_at");

ALTER TABLE "product_component_base_prices"
  ADD CONSTRAINT "product_component_base_prices_component_id_fkey"
  FOREIGN KEY ("component_id") REFERENCES "product_price_components"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_component_base_prices"
  ADD CONSTRAINT "product_component_base_prices_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "partner_product_component_price_overrides" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "partner_company_id" UUID NOT NULL,
  "component_id" UUID NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "currency_code" CHAR(3) NOT NULL DEFAULT 'USD',
  "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effective_to" TIMESTAMPTZ(3),
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_product_component_price_overrides_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_product_component_price_overrides_amount_check" CHECK ("amount" >= 0),
  CONSTRAINT "partner_product_component_price_overrides_currency_check" CHECK ("currency_code" = 'USD'),
  CONSTRAINT "partner_product_component_price_overrides_range_check"
    CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from")
);

CREATE UNIQUE INDEX "partner_product_component_price_overrides_current_key"
  ON "partner_product_component_price_overrides"("partner_company_id", "component_id")
  WHERE "effective_to" IS NULL;
CREATE INDEX "partner_product_component_price_overrides_component_id_partner_company_id_effective_from_idx"
  ON "partner_product_component_price_overrides"("component_id", "partner_company_id", "effective_from");
CREATE INDEX "partner_product_component_price_overrides_partner_company_id_component_id_idx"
  ON "partner_product_component_price_overrides"("partner_company_id", "component_id");
CREATE INDEX "partner_product_component_price_overrides_created_by_user_id_created_at_idx"
  ON "partner_product_component_price_overrides"("created_by_user_id", "created_at");

ALTER TABLE "partner_product_component_price_overrides"
  ADD CONSTRAINT "partner_product_component_price_overrides_partner_company_id_fkey"
  FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "partner_product_component_price_overrides"
  ADD CONSTRAINT "partner_product_component_price_overrides_component_id_fkey"
  FOREIGN KEY ("component_id") REFERENCES "product_price_components"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "partner_product_component_price_overrides"
  ADD CONSTRAINT "partner_product_component_price_overrides_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
