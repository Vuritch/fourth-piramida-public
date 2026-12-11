-- Preserve existing applied migrations and immutable financial history.
SET lock_timeout = '5s';
ALTER TABLE "operational_job_states" ALTER COLUMN "last_error" TYPE VARCHAR(500);
ALTER TABLE "booking_commercial_snapshots" ADD CONSTRAINT "booking_commercial_snapshots_settlement_currency_code_fkey" FOREIGN KEY ("settlement_currency_code") REFERENCES "settlement_currencies"("code") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "booking_commercial_revisions" ADD CONSTRAINT "booking_commercial_revisions_settlement_currency_code_fkey" FOREIGN KEY ("settlement_currency_code") REFERENCES "settlement_currencies"("code") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "ledger_daily_totals" ADD CONSTRAINT "ledger_daily_totals_currency_code_fkey" FOREIGN KEY ("currency_code") REFERENCES "settlement_currencies"("code") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "partner_financial_period_locks" ADD CONSTRAINT "partner_financial_period_locks_currency_code_fkey" FOREIGN KEY ("currency_code") REFERENCES "settlement_currencies"("code") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "partner_money_transfers" ADD CONSTRAINT "partner_money_transfers_currency_code_fkey" FOREIGN KEY ("currency_code") REFERENCES "settlement_currencies"("code") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "payment_reminders" ADD CONSTRAINT "payment_reminders_currency_code_fkey" FOREIGN KEY ("currency_code") REFERENCES "settlement_currencies"("code") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "booking_exception_cases" ADD CONSTRAINT "booking_exception_cases_currency_code_fkey" FOREIGN KEY ("currency_code") REFERENCES "settlement_currencies"("code") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "booking_commercial_snapshots" ADD CONSTRAINT "booking_commercial_snapshots_settlement_currency_code_format_check" CHECK ("settlement_currency_code"::text ~ '^[A-Z]{3}$') NOT VALID;
ALTER TABLE "booking_commercial_revisions" ADD CONSTRAINT "booking_commercial_revisions_settlement_currency_code_format_check" CHECK ("settlement_currency_code"::text ~ '^[A-Z]{3}$') NOT VALID;
ALTER TABLE "booking_customer_collections" ADD CONSTRAINT "booking_customer_collections_currency_code_format_check" CHECK ("currency_code"::text ~ '^[A-Z]{3}$') NOT VALID;
ALTER TABLE "booking_exception_cases" ADD CONSTRAINT "booking_exception_cases_currency_code_format_check" CHECK ("currency_code"::text ~ '^[A-Z]{3}$') NOT VALID;
ALTER TABLE "ledger_daily_totals" ADD CONSTRAINT "ledger_daily_totals_currency_code_format_check" CHECK ("currency_code"::text ~ '^[A-Z]{3}$') NOT VALID;
ALTER TABLE "live_fx_observations" ADD CONSTRAINT "live_fx_observations_base_currency_code_format_check" CHECK ("base_currency_code"::text ~ '^[A-Z]{3}$') NOT VALID;
ALTER TABLE "live_fx_observations" ADD CONSTRAINT "live_fx_observations_quote_currency_code_format_check" CHECK ("quote_currency_code"::text ~ '^[A-Z]{3}$') NOT VALID;
ALTER TABLE "partner_financial_period_locks" ADD CONSTRAINT "partner_financial_period_locks_currency_code_format_check" CHECK ("currency_code"::text ~ '^[A-Z]{3}$') NOT VALID;
ALTER TABLE "partner_money_transfers" ADD CONSTRAINT "partner_money_transfers_currency_code_format_check" CHECK ("currency_code"::text ~ '^[A-Z]{3}$') NOT VALID;
ALTER TABLE "payment_reminders" ADD CONSTRAINT "payment_reminders_currency_code_format_check" CHECK ("currency_code"::text ~ '^[A-Z]{3}$') NOT VALID;
CREATE OR REPLACE FUNCTION "protect_ledger_entries"() RETURNS TRIGGER AS $$
DECLARE original RECORD;
DECLARE found_count INTEGER;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'Posted ledger entries are immutable; post a reversal and correction.';
  END IF;
  IF NEW."type" = 'REVERSAL' THEN
    EXECUTE format('SELECT "partner_company_id", "currency_code", "signed_amount", "booking_id", "type" FROM %I."ledger_entries" WHERE "id" = $1', TG_TABLE_SCHEMA)
      INTO original USING NEW."reversal_of_id";
    GET DIAGNOSTICS found_count = ROW_COUNT;
    IF found_count <> 1 THEN
      RAISE EXCEPTION 'The reversed ledger entry does not exist.';
    END IF;
    IF original."type" = 'REVERSAL' THEN
      RAISE EXCEPTION 'A reversal cannot reverse another reversal.';
    END IF;
    IF original."partner_company_id" <> NEW."partner_company_id" OR
      original."currency_code" <> NEW."currency_code" OR
      original."signed_amount" <> -NEW."signed_amount" OR
      original."booking_id" IS DISTINCT FROM NEW."booking_id" THEN
      RAISE EXCEPTION 'A reversal must exactly negate an entry in the same Partner, currency, and booking.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;


CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "partner_statements" ADD CONSTRAINT "partner_statements_active_period_excl" EXCLUDE USING gist ("partner_company_id" WITH =, "currency_code" WITH =, tstzrange("period_start", "period_end", '[)') WITH &&) WHERE ("status" <> 'VOIDED');
RESET lock_timeout;
