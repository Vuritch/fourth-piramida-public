CREATE TYPE "product_option_selection_mode" AS ENUM ('SINGLE', 'MULTI');
CREATE TYPE "product_option_price_unit" AS ENUM ('ADULT', 'CHILD', 'INFANT', 'PERSON', 'VEHICLE', 'BOOKING', 'FLAT');

CREATE TABLE "product_option_groups" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "code" VARCHAR(50) NOT NULL,
  "label" VARCHAR(120) NOT NULL,
  "is_required" BOOLEAN NOT NULL DEFAULT false,
  "selection_mode" "product_option_selection_mode" NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_option_groups_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "product_option_groups_product_id_code_key"
  ON "product_option_groups"("product_id", "code");
CREATE INDEX "product_option_groups_product_id_is_active_sort_order_idx"
  ON "product_option_groups"("product_id", "is_active", "sort_order");
ALTER TABLE "product_option_groups" ADD CONSTRAINT "product_option_groups_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "product_option_choices" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "group_id" UUID NOT NULL,
  "code" VARCHAR(50) NOT NULL,
  "label" VARCHAR(120) NOT NULL,
  "is_included" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_option_choices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "product_option_choices_group_id_code_key"
  ON "product_option_choices"("group_id", "code");
CREATE INDEX "product_option_choices_group_id_is_active_sort_order_idx"
  ON "product_option_choices"("group_id", "is_active", "sort_order");
ALTER TABLE "product_option_choices" ADD CONSTRAINT "product_option_choices_group_id_fkey"
  FOREIGN KEY ("group_id") REFERENCES "product_option_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "product_option_base_prices" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "choice_id" UUID NOT NULL,
  "unit" "product_option_price_unit" NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "currency_code" CHAR(3) NOT NULL DEFAULT 'USD',
  "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effective_to" TIMESTAMPTZ(3),
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_option_base_prices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_option_base_prices_amount_check" CHECK ("amount" >= 0),
  CONSTRAINT "product_option_base_prices_currency_check" CHECK ("currency_code" = 'USD'),
  CONSTRAINT "product_option_base_prices_period_check"
    CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from")
);

CREATE UNIQUE INDEX "product_option_base_prices_current_key"
  ON "product_option_base_prices"("choice_id", "unit") WHERE "effective_to" IS NULL;
CREATE INDEX "product_option_base_prices_choice_id_unit_effective_from_idx"
  ON "product_option_base_prices"("choice_id", "unit", "effective_from");
CREATE INDEX "product_option_base_prices_created_by_user_id_created_at_idx"
  ON "product_option_base_prices"("created_by_user_id", "created_at");
ALTER TABLE "product_option_base_prices" ADD CONSTRAINT "product_option_base_prices_choice_id_fkey"
  FOREIGN KEY ("choice_id") REFERENCES "product_option_choices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_option_base_prices" ADD CONSTRAINT "product_option_base_prices_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "partner_product_option_price_overrides" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "partner_company_id" UUID NOT NULL,
  "choice_id" UUID NOT NULL,
  "unit" "product_option_price_unit" NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "currency_code" CHAR(3) NOT NULL DEFAULT 'USD',
  "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effective_to" TIMESTAMPTZ(3),
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_product_option_price_overrides_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_product_option_price_overrides_amount_check" CHECK ("amount" >= 0),
  CONSTRAINT "partner_product_option_price_overrides_currency_check" CHECK ("currency_code" = 'USD'),
  CONSTRAINT "partner_product_option_price_overrides_period_check"
    CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from")
);

CREATE UNIQUE INDEX "partner_product_option_price_overrides_current_key"
  ON "partner_product_option_price_overrides"("partner_company_id", "choice_id", "unit")
  WHERE "effective_to" IS NULL;
CREATE INDEX "partner_product_option_price_overrides_choice_id_partner_company_id_unit_effective_from_idx"
  ON "partner_product_option_price_overrides"("choice_id", "partner_company_id", "unit", "effective_from");
CREATE INDEX "partner_product_option_price_overrides_partner_company_id_choice_id_idx"
  ON "partner_product_option_price_overrides"("partner_company_id", "choice_id");
CREATE INDEX "partner_product_option_price_overrides_created_by_user_id_created_at_idx"
  ON "partner_product_option_price_overrides"("created_by_user_id", "created_at");
ALTER TABLE "partner_product_option_price_overrides"
  ADD CONSTRAINT "partner_product_option_price_overrides_partner_company_id_fkey"
  FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "partner_product_option_price_overrides"
  ADD CONSTRAINT "partner_product_option_price_overrides_choice_id_fkey"
  FOREIGN KEY ("choice_id") REFERENCES "product_option_choices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "partner_product_option_price_overrides"
  ADD CONSTRAINT "partner_product_option_price_overrides_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
