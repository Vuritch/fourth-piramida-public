CREATE TABLE "partner_due_states" (
  "partner_company_id" UUID NOT NULL,
  "revision" BIGINT NOT NULL DEFAULT 0,
  "cached_revision" BIGINT NOT NULL DEFAULT -1,
  "as_of_day" DATE,
  "payload" JSONB,
  CONSTRAINT "partner_due_states_pkey" PRIMARY KEY ("partner_company_id"),
  CONSTRAINT "partner_due_states_partner_company_id_fkey" FOREIGN KEY ("partner_company_id")
    REFERENCES "partner_companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

INSERT INTO "partner_due_states" ("partner_company_id")
SELECT "id" FROM "partner_companies";

CREATE FUNCTION "create_partner_due_state"() RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO "partner_due_states" ("partner_company_id") VALUES (NEW."id");
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "partner_company_due_state_create" AFTER INSERT ON "partner_companies"
  FOR EACH ROW EXECUTE FUNCTION "create_partner_due_state"();

CREATE FUNCTION "invalidate_partner_due_state"() RETURNS TRIGGER AS $$
DECLARE
  partner_id UUID;
BEGIN
  IF TG_TABLE_NAME = 'partner_statement_lines' THEN
    SELECT "partner_company_id" INTO partner_id FROM "partner_statements" WHERE "id" = NEW."statement_id";
  ELSE
    partner_id := NEW."partner_company_id";
  END IF;
  UPDATE "partner_due_states" SET "revision" = "revision" + 1
    WHERE "partner_company_id" = partner_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "ledger_entry_due_state_invalidate" AFTER INSERT ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION "invalidate_partner_due_state"();
CREATE TRIGGER "payment_terms_due_state_invalidate" AFTER INSERT ON "partner_payment_term_versions"
  FOR EACH ROW EXECUTE FUNCTION "invalidate_partner_due_state"();
CREATE TRIGGER "statement_due_state_invalidate" AFTER INSERT OR UPDATE ON "partner_statements"
  FOR EACH ROW EXECUTE FUNCTION "invalidate_partner_due_state"();
CREATE TRIGGER "statement_line_due_state_invalidate" AFTER INSERT ON "partner_statement_lines"
  FOR EACH ROW EXECUTE FUNCTION "invalidate_partner_due_state"();
