ALTER TABLE "partner_due_states" ADD COLUMN "projection" JSONB,
  ADD COLUMN "requires_rebuild" BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE "partner_due_pending_entries" (
  "ledger_entry_id" UUID NOT NULL PRIMARY KEY REFERENCES "ledger_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "partner_company_id" UUID NOT NULL REFERENCES "partner_companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "partner_due_pending_entries_partner_company_id_idx" ON "partner_due_pending_entries"("partner_company_id");

CREATE OR REPLACE FUNCTION "invalidate_partner_due_state"() RETURNS TRIGGER AS $$
DECLARE partner_id UUID;
BEGIN
  IF TG_TABLE_NAME = 'partner_statement_lines' THEN
    SELECT "partner_company_id" INTO partner_id FROM "partner_statements" WHERE "id" = NEW."statement_id";
  ELSE
    partner_id := NEW."partner_company_id";
  END IF;
  UPDATE "partner_due_states" SET "revision" = "revision" + 1,
    "requires_rebuild" = "requires_rebuild" OR TG_TABLE_NAME <> 'ledger_entries'
    WHERE "partner_company_id" = partner_id;
  IF TG_TABLE_NAME = 'ledger_entries' THEN
    INSERT INTO "partner_due_pending_entries" ("ledger_entry_id", "partner_company_id")
      VALUES (NEW."id", partner_id);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DO $$
DECLARE due_schema text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION %I.invalidate_partner_due_state() SET search_path = %I, pg_catalog', due_schema, due_schema);
END;
$$;
CREATE INDEX "ledger_entries_partner_company_id_created_at_id_idx" ON "ledger_entries"("partner_company_id", "created_at", "id");
