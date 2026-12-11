BEGIN;
CREATE TABLE "partner_financial_period_locks" (
  "partner_company_id" UUID NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "revision" BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY ("partner_company_id", "currency_code")
);

-- A write barrier, rather than only an advisory lock, also protects transactions
-- using an older repeatable-read/serializable snapshot (they must retry).
CREATE FUNCTION "lock_partner_financial_period"(partner_id UUID, currency CHAR(3)) RETURNS VOID AS $$
BEGIN
  INSERT INTO "partner_financial_period_locks" AS locks
    ("partner_company_id", "currency_code", "revision") VALUES (partner_id, currency, 1)
    ON CONFLICT ("partner_company_id", "currency_code") DO UPDATE SET "revision" = locks."revision" + 1;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION "reject_closed_period_posting"() RETURNS TRIGGER AS $$
BEGIN
  PERFORM "lock_partner_financial_period"(NEW."partner_company_id", NEW."currency_code");
  IF EXISTS (SELECT 1 FROM "partner_statements" WHERE "partner_company_id" = NEW."partner_company_id"
    AND "currency_code" = NEW."currency_code" AND "issued_at" IS NOT NULL
    AND NEW."posted_at" < "period_end") THEN
    RAISE EXCEPTION 'FINANCIAL_PERIOD_CLOSED: Use an open-period correcting entry.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION "validate_statement_issuance"() RETURNS TRIGGER AS $$
DECLARE opening NUMERIC;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."issued_at" IS NOT NULL AND NEW."issued_at" IS DISTINCT FROM OLD."issued_at" THEN
    RAISE EXCEPTION 'The original statement issue date is immutable.' USING ERRCODE = '23514';
  END IF;
  IF NEW."status" NOT IN ('PREPARED', 'VOIDED') AND NEW."issued_at" IS NULL THEN
    RAISE EXCEPTION 'STATEMENT_SNAPSHOT_STALE: An issued statement requires an issue date.' USING ERRCODE = '23514';
  END IF;
  IF NEW."issued_at" IS NULL OR (TG_OP = 'UPDATE' AND OLD."issued_at" IS NOT NULL) THEN RETURN NEW; END IF;
  PERFORM "lock_partner_financial_period"(NEW."partner_company_id", NEW."currency_code");
  SELECT COALESCE(SUM("signed_amount"), 0) INTO opening FROM "ledger_entries"
    WHERE "partner_company_id" = NEW."partner_company_id" AND "currency_code" = NEW."currency_code"
      AND "posted_at" < NEW."period_start";
  IF opening <> NEW."opening_balance" OR EXISTS (
    SELECT 1 FROM (
      SELECT "id", "signed_amount", "type", "booking_id", "posted_at", "memo" FROM "ledger_entries"
      WHERE "partner_company_id" = NEW."partner_company_id" AND "currency_code" = NEW."currency_code"
        AND "posted_at" >= NEW."period_start" AND "posted_at" < NEW."period_end"
    ) movement FULL JOIN (
      SELECT "ledger_entry_id", "signed_amount", "type", "booking_id", "posted_at", "memo"
      FROM "partner_statement_lines" WHERE "statement_id" = NEW."id"
    ) line ON movement."id" = line."ledger_entry_id"
    WHERE movement."id" IS NULL OR line."ledger_entry_id" IS NULL OR
      ROW(movement."signed_amount", movement."type", movement."booking_id", movement."posted_at", movement."memo")
      IS DISTINCT FROM ROW(line."signed_amount", line."type", line."booking_id", line."posted_at", line."memo")
  ) OR NEW."closing_balance" <> opening + COALESCE((SELECT SUM("signed_amount") FROM "partner_statement_lines"
    WHERE "statement_id" = NEW."id"), 0) THEN
    RAISE EXCEPTION 'STATEMENT_SNAPSHOT_STALE: Void and prepare the statement again before issuing it.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE target_schema TEXT := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION %I.lock_partner_financial_period(UUID, CHAR) SET search_path = %I, pg_catalog', target_schema, target_schema);
  EXECUTE format('ALTER FUNCTION %I.reject_closed_period_posting() SET search_path = %I, pg_catalog', target_schema, target_schema);
  EXECUTE format('ALTER FUNCTION %I.validate_statement_issuance() SET search_path = %I, pg_catalog', target_schema, target_schema);
END;
$$;
CREATE TRIGGER "ledger_closed_period_guard" BEFORE INSERT ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION "reject_closed_period_posting"();
CREATE TRIGGER "partner_statement_issuance_guard" BEFORE INSERT OR UPDATE ON "partner_statements"
  FOR EACH ROW EXECUTE FUNCTION "validate_statement_issuance"();
-- Rebuild cached dues after changing the financial date used for due dates.
UPDATE "partner_due_states" SET "requires_rebuild" = TRUE, "revision" = "revision" + 1;
COMMIT;
