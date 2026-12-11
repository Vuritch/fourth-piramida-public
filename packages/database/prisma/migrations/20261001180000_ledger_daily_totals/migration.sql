BEGIN;
-- Block postings while backfilling so every immutable event is represented exactly once.
LOCK TABLE "ledger_entries" IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE "ledger_daily_totals" (
  "partner_company_id" UUID NOT NULL REFERENCES "partner_companies"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "posted_day" DATE NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "type" "ledger_entry_type" NOT NULL,
  "signed_amount" DECIMAL(28,2) NOT NULL,
  "movement_count" BIGINT NOT NULL CHECK ("movement_count" >= 0),
  PRIMARY KEY ("partner_company_id", "posted_day", "currency_code", "type")
);
CREATE INDEX "ledger_daily_totals_posted_day_currency_code_idx" ON "ledger_daily_totals"("posted_day", "currency_code");
INSERT INTO "ledger_daily_totals"
  SELECT "partner_company_id", ("posted_at" AT TIME ZONE 'UTC')::date, "currency_code", "type",
    SUM("signed_amount"), COUNT(*) FROM "ledger_entries" GROUP BY 1,2,3,4;

CREATE FUNCTION "update_ledger_daily_totals"() RETURNS TRIGGER AS $$
DECLARE movement RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE "ledger_daily_totals" SET "signed_amount" = "signed_amount" - OLD."signed_amount",
      "movement_count" = "movement_count" - 1
      WHERE "partner_company_id" = OLD."partner_company_id"
        AND "posted_day" = (OLD."posted_at" AT TIME ZONE 'UTC')::date
        AND "currency_code" = OLD."currency_code" AND "type" = OLD."type";
    DELETE FROM "ledger_daily_totals" WHERE "partner_company_id" = OLD."partner_company_id"
      AND "posted_day" = (OLD."posted_at" AT TIME ZONE 'UTC')::date
      AND "currency_code" = OLD."currency_code" AND "type" = OLD."type" AND "movement_count" = 0;
    RETURN OLD;
  END IF;
  movement := NEW;
  INSERT INTO "ledger_daily_totals" AS totals
    ("partner_company_id", "posted_day", "currency_code", "type", "signed_amount", "movement_count")
    VALUES (movement."partner_company_id", (movement."posted_at" AT TIME ZONE 'UTC')::date,
      movement."currency_code", movement."type", movement."signed_amount", 1)
    ON CONFLICT ("partner_company_id", "posted_day", "currency_code", "type") DO UPDATE SET
      "signed_amount" = totals."signed_amount" + EXCLUDED."signed_amount",
      "movement_count" = totals."movement_count" + EXCLUDED."movement_count";
  RETURN movement;
END;
$$ LANGUAGE plpgsql;
DO $$
DECLARE projection_schema text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION %I.update_ledger_daily_totals() SET search_path = %I, pg_catalog',
    projection_schema, projection_schema);
END;
$$;
CREATE TRIGGER "ledger_daily_total_posting" AFTER INSERT OR DELETE ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION "update_ledger_daily_totals"();
COMMIT;
