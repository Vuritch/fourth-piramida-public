CREATE OR REPLACE FUNCTION "protect_ledger_entries"() RETURNS TRIGGER AS $$
DECLARE original RECORD;
DECLARE found_count INTEGER;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'Posted ledger entries are immutable; post a reversal and correction.';
  END IF;
  IF NEW."type" = 'REVERSAL' THEN
    EXECUTE format('SELECT "partner_company_id", "currency_code", "signed_amount", "booking_id" FROM %I."ledger_entries" WHERE "id" = $1', TG_TABLE_SCHEMA)
      INTO original USING NEW."reversal_of_id";
    GET DIAGNOSTICS found_count = ROW_COUNT;
    IF found_count <> 1 THEN
      RAISE EXCEPTION 'The reversed ledger entry does not exist.';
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

CREATE TRIGGER "ledger_entries_truncate_guard" BEFORE TRUNCATE ON "ledger_entries"
  FOR EACH STATEMENT EXECUTE FUNCTION "protect_ledger_entries"();
