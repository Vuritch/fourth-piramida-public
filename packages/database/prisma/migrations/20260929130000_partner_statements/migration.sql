CREATE TYPE "partner_statement_status" AS ENUM ('PREPARED', 'AWAITING_PARTNER_REVIEW', 'DISPUTED', 'RESOLVED', 'CLOSED');

CREATE TABLE "partner_statements" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "partner_company_id" UUID NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "period_start" TIMESTAMPTZ(3) NOT NULL,
  "period_end" TIMESTAMPTZ(3) NOT NULL,
  "opening_balance" DECIMAL(14,2) NOT NULL,
  "closing_balance" DECIMAL(14,2) NOT NULL,
  "status" "partner_statement_status" NOT NULL DEFAULT 'PREPARED',
  "prepared_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "issued_at" TIMESTAMPTZ(3),
  "accepted_at" TIMESTAMPTZ(3),
  "closed_at" TIMESTAMPTZ(3),
  "prepared_by_user_id" UUID NOT NULL,
  CONSTRAINT "partner_statements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_statements_period_check" CHECK ("period_start" < "period_end"),
  CONSTRAINT "partner_statements_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_statements_currency_code_fkey" FOREIGN KEY ("currency_code") REFERENCES "settlement_currencies"("code") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_statements_prepared_by_user_id_fkey" FOREIGN KEY ("prepared_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "partner_statements_partner_company_id_currency_code_period_end_idx" ON "partner_statements"("partner_company_id", "currency_code", "period_end");

CREATE TABLE "partner_statement_lines" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "statement_id" UUID NOT NULL,
  "ledger_entry_id" UUID NOT NULL,
  "signed_amount" DECIMAL(14,2) NOT NULL,
  "type" "ledger_entry_type" NOT NULL,
  "booking_id" UUID,
  "posted_at" TIMESTAMPTZ(3) NOT NULL,
  "memo" VARCHAR(500),
  CONSTRAINT "partner_statement_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_statement_lines_ledger_entry_id_key" UNIQUE ("ledger_entry_id"),
  CONSTRAINT "partner_statement_lines_statement_id_fkey" FOREIGN KEY ("statement_id") REFERENCES "partner_statements"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_statement_lines_ledger_entry_id_fkey" FOREIGN KEY ("ledger_entry_id") REFERENCES "ledger_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "partner_statement_lines_statement_id_posted_at_idx" ON "partner_statement_lines"("statement_id", "posted_at");

CREATE TABLE "partner_statement_events" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "statement_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "action" VARCHAR(40) NOT NULL,
  "note" VARCHAR(1000),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_statement_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_statement_events_statement_id_fkey" FOREIGN KEY ("statement_id") REFERENCES "partner_statements"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_statement_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "partner_statement_events_statement_id_created_at_idx" ON "partner_statement_events"("statement_id", "created_at");

CREATE FUNCTION "protect_partner_statement_snapshots"() RETURNS TRIGGER AS $$
BEGIN
  IF ROW(NEW."partner_company_id", NEW."currency_code", NEW."period_start", NEW."period_end",
    NEW."opening_balance", NEW."closing_balance", NEW."prepared_at", NEW."prepared_by_user_id")
    IS DISTINCT FROM ROW(OLD."partner_company_id", OLD."currency_code", OLD."period_start", OLD."period_end",
    OLD."opening_balance", OLD."closing_balance", OLD."prepared_at", OLD."prepared_by_user_id") THEN
    RAISE EXCEPTION 'Statement financial snapshots are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "partner_statements_snapshot_guard" BEFORE UPDATE ON "partner_statements"
  FOR EACH ROW EXECUTE FUNCTION "protect_partner_statement_snapshots"();

CREATE FUNCTION "protect_partner_statement_children"() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Statement lines and events are immutable.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "partner_statement_lines_immutable_guard" BEFORE UPDATE OR DELETE ON "partner_statement_lines"
  FOR EACH ROW EXECUTE FUNCTION "protect_partner_statement_children"();
CREATE TRIGGER "partner_statement_events_immutable_guard" BEFORE UPDATE OR DELETE ON "partner_statement_events"
  FOR EACH ROW EXECUTE FUNCTION "protect_partner_statement_children"();
