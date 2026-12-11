ALTER TYPE "partner_statement_status" ADD VALUE 'VOIDED';
ALTER TABLE "partner_statement_lines" DROP CONSTRAINT "partner_statement_lines_ledger_entry_id_key";
CREATE UNIQUE INDEX "partner_statement_lines_statement_id_ledger_entry_id_key"
  ON "partner_statement_lines"("statement_id", "ledger_entry_id");
