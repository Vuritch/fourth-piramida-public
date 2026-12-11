CREATE TABLE "settlement_currencies" (
  "code" CHAR(3) NOT NULL,
  "display_name" VARCHAR(80) NOT NULL,
  "is_enabled" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "settlement_currencies_pkey" PRIMARY KEY ("code"),
  CONSTRAINT "settlement_currencies_code_check" CHECK ("code" ~ '^[A-Z]{3}$')
);

INSERT INTO "settlement_currencies" ("code", "display_name", "is_enabled") VALUES
  ('USD', 'US Dollar', true),
  ('EUR', 'Euro', false),
  ('GBP', 'British Pound', false),
  ('PLN', 'Polish Zloty', false),
  ('EGP', 'Egyptian Pound', false);

CREATE TABLE "commercial_fx_rates" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "currency_code" CHAR(3) NOT NULL,
  "units_per_usd" DECIMAL(18,8) NOT NULL,
  "reference_rate" DECIMAL(18,8),
  "reference_source" VARCHAR(160),
  "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effective_to" TIMESTAMPTZ(3),
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "commercial_fx_rates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "commercial_fx_rates_positive_check"
    CHECK ("units_per_usd" > 0 AND ("reference_rate" IS NULL OR "reference_rate" > 0)),
  CONSTRAINT "commercial_fx_rates_period_check"
    CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from"),
  CONSTRAINT "commercial_fx_rates_non_usd_check" CHECK ("currency_code" <> 'USD')
);
CREATE UNIQUE INDEX "commercial_fx_rates_current_key"
  ON "commercial_fx_rates"("currency_code") WHERE "effective_to" IS NULL;
CREATE INDEX "commercial_fx_rates_currency_code_effective_from_idx"
  ON "commercial_fx_rates"("currency_code", "effective_from");
CREATE INDEX "commercial_fx_rates_created_by_user_id_created_at_idx"
  ON "commercial_fx_rates"("created_by_user_id", "created_at");
ALTER TABLE "commercial_fx_rates" ADD CONSTRAINT "commercial_fx_rates_currency_code_fkey"
  FOREIGN KEY ("currency_code") REFERENCES "settlement_currencies"("code") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "commercial_fx_rates" ADD CONSTRAINT "commercial_fx_rates_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
