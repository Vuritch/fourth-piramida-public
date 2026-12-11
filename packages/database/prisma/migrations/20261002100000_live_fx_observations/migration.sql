CREATE TABLE "live_fx_observations" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(), "base_currency_code" CHAR(3) NOT NULL, "quote_currency_code" CHAR(3) NOT NULL,
  "units_per_base" DECIMAL(18,8) NOT NULL CHECK ("units_per_base" > 0),
  "provider" VARCHAR(60) NOT NULL, "source" VARCHAR(500) NOT NULL,
  "rate_timestamp" TIMESTAMPTZ(3) NOT NULL, "fetched_at" TIMESTAMPTZ(3) NOT NULL, "next_update_at" TIMESTAMPTZ(3) NOT NULL,
  "override_reason" VARCHAR(1000), "actor_id" UUID,
  CHECK (("provider" = 'MANUAL_OVERRIDE' AND "override_reason" IS NOT NULL AND "actor_id" IS NOT NULL) OR
    ("provider" <> 'MANUAL_OVERRIDE' AND "override_reason" IS NULL))
);
CREATE UNIQUE INDEX "live_fx_observations_provider_base_currency_code_quote_curre_key"
  ON "live_fx_observations"("provider", "base_currency_code", "quote_currency_code", "rate_timestamp");
CREATE INDEX "live_fx_observations_quote_currency_code_rate_timestamp_idx" ON "live_fx_observations"("quote_currency_code", "rate_timestamp" DESC);
CREATE FUNCTION "protect_live_fx_observations"() RETURNS TRIGGER AS $$
BEGIN RAISE EXCEPTION 'Fetched and overridden exchange rates are immutable.'; END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "live_fx_observations_immutable_guard" BEFORE UPDATE OR DELETE ON "live_fx_observations"
  FOR EACH ROW EXECUTE FUNCTION "protect_live_fx_observations"();
CREATE TRIGGER "live_fx_observations_truncate_guard" BEFORE TRUNCATE ON "live_fx_observations"
  FOR EACH STATEMENT EXECUTE FUNCTION "protect_live_fx_observations"();
ALTER TABLE "booking_customer_collection_conversions" ADD COLUMN "live_fx_observation_id" UUID REFERENCES "live_fx_observations"("id") ON DELETE RESTRICT;
