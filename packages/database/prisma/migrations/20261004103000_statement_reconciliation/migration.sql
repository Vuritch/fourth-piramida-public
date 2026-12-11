BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE "partner_statement_reconciliations" (
  "id" UUID NOT NULL DEFAULT uuidv7() PRIMARY KEY,
  "statement_id" UUID NOT NULL UNIQUE REFERENCES "partner_statements"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actor_id" UUID NOT NULL REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "original_opening_balance" DECIMAL(14,2) NOT NULL,
  "original_closing_balance" DECIMAL(14,2) NOT NULL,
  "frozen_lines_total" DECIMAL(28,2) NOT NULL,
  "frozen_line_count" INTEGER NOT NULL CHECK ("frozen_line_count" >= 0),
  "corrected_closing_balance" DECIMAL(28,2) NOT NULL,
  "reason" VARCHAR(1000) NOT NULL CHECK (length(trim("reason")) BETWEEN 10 AND 1000),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "partner_statement_reconciliations_actor_id_idx" ON "partner_statement_reconciliations"("actor_id");

CREATE FUNCTION "validate_statement_reconciliation"() RETURNS TRIGGER AS $$
DECLARE original "partner_statements"%ROWTYPE; total NUMERIC; line_count INTEGER; actor_role TEXT;
BEGIN
  SELECT * INTO original FROM "partner_statements" WHERE "id" = NEW."statement_id" FOR UPDATE;
  SELECT "role"::text INTO actor_role FROM "user" WHERE "id" = NEW."actor_id" FOR SHARE;
  IF actor_role IS DISTINCT FROM 'PLATFORM_ADMIN' OR original."issued_at" IS NULL OR original."status" = 'VOIDED' THEN
    RAISE EXCEPTION 'STATEMENT_RECONCILIATION_INVALID: An admin can reconcile an issued statement only.' USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(SUM("signed_amount"),0), COUNT(*) INTO total, line_count
    FROM "partner_statement_lines" WHERE "statement_id" = NEW."statement_id";
  IF original."closing_balance" = original."opening_balance" + total OR
    ROW(NEW."original_opening_balance", NEW."original_closing_balance", NEW."frozen_lines_total", NEW."frozen_line_count", NEW."corrected_closing_balance")
    IS DISTINCT FROM ROW(original."opening_balance", original."closing_balance", total, line_count, original."opening_balance" + total) THEN
    RAISE EXCEPTION 'STATEMENT_RECONCILIATION_INVALID: Correction must match the original opening balance and frozen lines.' USING ERRCODE = '23514';
  END IF;
  NEW."reason" := trim(NEW."reason");
  NEW."created_at" := CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE FUNCTION "audit_statement_reconciliation"() RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO "partner_statement_events" ("statement_id", "actor_id", "action", "note", "created_at")
    VALUES (NEW."statement_id", NEW."actor_id", 'RECONCILE', NEW."reason", NEW."created_at");
  INSERT INTO "administrative_audit_events" ("actor_id", "partner_company_id", "category", "entity_type", "entity_id", "action", "detail", "created_at")
    SELECT NEW."actor_id", "partner_company_id", 'FINANCE', 'STATEMENT', NEW."statement_id", 'STATEMENT_BALANCE_RECONCILED',
      json_build_object('correctionId', NEW."id", 'originalOpeningBalance', NEW."original_opening_balance", 'originalClosingBalance', NEW."original_closing_balance", 'frozenLinesTotal', NEW."frozen_lines_total", 'frozenLineCount', NEW."frozen_line_count", 'correctedClosingBalance', NEW."corrected_closing_balance", 'reason', NEW."reason")::text,
      NEW."created_at" FROM "partner_statements" WHERE "id" = NEW."statement_id";
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE FUNCTION "protect_issued_statement_lines"() RETURNS TRIGGER AS $$
DECLARE issued TIMESTAMPTZ; state TEXT;
BEGIN
  SELECT "issued_at", "status"::text INTO issued, state FROM "partner_statements" WHERE "id" = NEW."statement_id" FOR UPDATE;
  IF issued IS NOT NULL OR state = 'VOIDED' THEN
    RAISE EXCEPTION 'Issued and voided statement lines are frozen.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DO $$
DECLARE target_schema TEXT := current_schema(); name TEXT;
BEGIN
  FOREACH name IN ARRAY ARRAY['validate_statement_reconciliation', 'audit_statement_reconciliation', 'protect_issued_statement_lines'] LOOP
    EXECUTE format('ALTER FUNCTION %I.%I() SET search_path = %I, pg_catalog', target_schema, name, target_schema);
  END LOOP;
END;
$$;
CREATE TRIGGER "partner_statement_reconciliation_validation" BEFORE INSERT ON "partner_statement_reconciliations" FOR EACH ROW EXECUTE FUNCTION "validate_statement_reconciliation"();
CREATE TRIGGER "partner_statement_reconciliation_audit" AFTER INSERT ON "partner_statement_reconciliations" FOR EACH ROW EXECUTE FUNCTION "audit_statement_reconciliation"();
CREATE TRIGGER "partner_statement_reconciliations_immutable_guard" BEFORE UPDATE OR DELETE ON "partner_statement_reconciliations" FOR EACH ROW EXECUTE FUNCTION "protect_partner_statement_children"();
CREATE TRIGGER "partner_statement_lines_insert_guard" BEFORE INSERT ON "partner_statement_lines" FOR EACH ROW EXECUTE FUNCTION "protect_issued_statement_lines"();

CREATE VIEW "financial_statement_integrity" AS
WITH totals AS (SELECT s.id, s.issued_at, s.opening_balance, s.closing_balance,
  COALESCE(SUM(l.signed_amount),0) AS lines_total, COUNT(l.id)::integer AS line_count
  FROM "partner_statements" s LEFT JOIN "partner_statement_lines" l ON l.statement_id=s.id GROUP BY s.id)
SELECT s.*, r.id AS reconciliation_id,
  (r.id IS NOT NULL AND ROW(r.original_opening_balance, r.original_closing_balance, r.frozen_lines_total, r.frozen_line_count, r.corrected_closing_balance)
    IS NOT DISTINCT FROM ROW(s.opening_balance, s.closing_balance, s.lines_total, s.line_count, s.opening_balance+s.lines_total)) AS reconciliation_valid,
  CASE WHEN r.id IS NOT NULL THEN ROW(r.original_opening_balance, r.original_closing_balance, r.frozen_lines_total, r.frozen_line_count, r.corrected_closing_balance)
    IS DISTINCT FROM ROW(s.opening_balance, s.closing_balance, s.lines_total, s.line_count, s.opening_balance+s.lines_total)
    ELSE s.issued_at IS NOT NULL AND s.closing_balance <> s.opening_balance+s.lines_total END AS unresolved
FROM totals s LEFT JOIN "partner_statement_reconciliations" r ON r.statement_id=s.id;
COMMIT;
