ALTER TABLE "partner_companies" ADD COLUMN "negative_wallet_warning_enabled" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TYPE "ledger_entry_type" ADD VALUE 'MONTHLY_WALLET_TRANSFER';

CREATE TABLE "monthly_finance_cutovers" (
  "partner_company_id" UUID PRIMARY KEY REFERENCES "partner_companies"("id"),
  "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completed_at" TIMESTAMPTZ(3)
);
CREATE TABLE "monthly_finance_settlements" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "partner_company_id" UUID NOT NULL REFERENCES "partner_companies"("id"),
  "billing_month" VARCHAR(7) NOT NULL CHECK (billing_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  "currency_code" CHAR(3) NOT NULL REFERENCES "settlement_currencies"("code"),
  "amount" NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  "amount_usd" NUMERIC(14,2) NOT NULL CHECK (amount_usd >= 0),
  "units_per_usd" NUMERIC(18,8) NOT NULL CHECK (units_per_usd > 0),
  "fx_version_id" UUID REFERENCES "commercial_fx_rates"("id"),
  "operation_id" UUID NOT NULL UNIQUE REFERENCES "financial_operations"("id"),
  "initial_overdue_usd" NUMERIC(14,2) NOT NULL DEFAULT 0,
  "remaining_overdue_usd" NUMERIC(14,2) NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (remaining_overdue_usd >= 0 AND remaining_overdue_usd <= amount_usd),
  UNIQUE (partner_company_id, currency_code, billing_month)
);
CREATE INDEX "monthly_finance_overdue_idx" ON "monthly_finance_settlements" (partner_company_id, billing_month, currency_code);
CREATE TABLE "monthly_finance_sources" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "settlement_id" UUID NOT NULL REFERENCES "monthly_finance_settlements"("id"),
  "ledger_entry_id" UUID NOT NULL UNIQUE REFERENCES "ledger_entries"("id"),
  "transfer_entry_id" UUID NOT NULL UNIQUE REFERENCES "ledger_entries"("id"),
  "amount" NUMERIC(14,2) NOT NULL CHECK (amount > 0)
);
CREATE TABLE "monthly_finance_repayments" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "settlement_id" UUID NOT NULL REFERENCES "monthly_finance_settlements"("id"),
  "operation_id" UUID NOT NULL REFERENCES "financial_operations"("id"),
  "amount_usd" NUMERIC(14,2) NOT NULL CHECK (amount_usd <> 0),
  "kind" VARCHAR(30) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (settlement_id, operation_id, kind)
);
CREATE TRIGGER "monthly_finance_sources_immutable" BEFORE UPDATE OR DELETE ON "monthly_finance_sources" FOR EACH ROW EXECUTE FUNCTION "wallet_history_immutable"();
CREATE TRIGGER "monthly_finance_repayments_immutable" BEFORE UPDATE OR DELETE ON "monthly_finance_repayments" FOR EACH ROW EXECUTE FUNCTION "wallet_history_immutable"();

-- Preserve the existing sign rules and admit only the new negative transfer.
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_sign_by_type;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_sign_by_type CHECK (
 (type::text IN ('BOOKING_B2B_CHARGE','CANCELLATION_CHARGE','NO_SHOW_CHARGE','PARTNER_PAYOUT','FINANCE_TO_WALLET','FINANCE_WITHDRAWAL','PAYOUT_FEE','WALLET_RECOVERY_DEBT') AND signed_amount>0)
 OR (type::text IN ('FP_COLLECTION_APPLIED_TO_B2B','FP_COLLECTION_APPLIED_TO_EXCEPTION','PARTNER_CREDIT','PARTNER_PAYMENT','WALLET_SETTLEMENT','WALLET_RECOVERY_PAYMENT','FINANCE_RETURN_CREDIT','MONTHLY_WALLET_TRANSFER') AND signed_amount<0)
 OR type::text IN ('REVERSAL','COLLECTION_RECONCILIATION','MANUAL_ADJUSTMENT','WALLET_SETTLEMENT_CORRECTION')
);
-- Mandatory monthly debits retain existing holds. Creating/increasing a hold
-- still requires available cash; a settlement never releases a paid commitment.
DO $$ DECLARE definition text; BEGIN
 definition:=pg_get_functiondef('wallet_financial_constraint'::regproc);
 definition:=replace(definition,
 'IF holds > 0 AND (cash < 0 OR cash < holds) THEN RAISE EXCEPTION ''Wallet funds cannot be over-reserved.''; END IF;',
 'IF TG_TABLE_NAME=''wallet_reservations'' THEN
 IF NEW.status=''ACTIVE'' THEN
   IF TG_OP=''INSERT'' THEN
     IF cash<holds THEN RAISE EXCEPTION ''Wallet funds cannot be over-reserved.''; END IF;
   ELSIF OLD.status<>''ACTIVE'' OR NEW.amount>OLD.amount THEN
     IF cash<holds THEN RAISE EXCEPTION ''Wallet funds cannot be over-reserved.''; END IF;
   END IF;
 END IF; END IF;');
 EXECUTE definition;
END $$;
CREATE FUNCTION monthly_finance_snapshot_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR (to_jsonb(NEW)-'remaining_overdue_usd') IS DISTINCT FROM (to_jsonb(OLD)-'remaining_overdue_usd') THEN
  RAISE EXCEPTION 'Monthly settlement snapshots are immutable; use linked correcting entries.';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER monthly_snapshot_guard BEFORE UPDATE OR DELETE ON monthly_finance_settlements FOR EACH ROW EXECUTE FUNCTION monthly_finance_snapshot_guard();
CREATE TRIGGER monthly_sources_no_truncate BEFORE TRUNCATE ON monthly_finance_sources FOR EACH STATEMENT EXECUTE FUNCTION wallet_history_immutable();
CREATE TRIGGER monthly_repayments_no_truncate BEFORE TRUNCATE ON monthly_finance_repayments FOR EACH STATEMENT EXECUTE FUNCTION wallet_history_immutable();
CREATE TRIGGER monthly_settlements_no_truncate BEFORE TRUNCATE ON monthly_finance_settlements FOR EACH STATEMENT EXECUTE FUNCTION wallet_history_immutable();
CREATE FUNCTION reject_closed_monthly_posting() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE closed boolean;
BEGIN
 EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.monthly_finance_settlements WHERE partner_company_id=$1 AND currency_code=$2 AND billing_month=to_char($3 AT TIME ZONE ''Africa/Cairo'',''YYYY-MM''))',TG_TABLE_SCHEMA)
 INTO closed USING NEW.partner_company_id,NEW.currency_code,NEW.posted_at;
 IF closed THEN RAISE EXCEPTION 'FINANCIAL_PERIOD_CLOSED: Use an open-period correcting entry.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER monthly_finance_closed_period BEFORE INSERT ON ledger_entries FOR EACH ROW EXECUTE FUNCTION reject_closed_monthly_posting();

ALTER TABLE monthly_finance_settlements ADD CONSTRAINT monthly_initial_overdue_bounds CHECK (initial_overdue_usd>=0 AND initial_overdue_usd<=amount_usd);
CREATE FUNCTION monthly_finance_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sid uuid; invalid_count integer;
BEGIN
 IF TG_TABLE_NAME='monthly_finance_settlements' THEN sid:=NEW.id; ELSE sid:=NEW.settlement_id; END IF;
 EXECUTE format('SELECT count(*) FROM %I.monthly_finance_settlements m WHERE m.id=$1 AND (
  m.remaining_overdue_usd<>m.initial_overdue_usd-coalesce((SELECT sum(r.amount_usd) FROM %I.monthly_finance_repayments r WHERE r.settlement_id=m.id),0)
  OR m.amount<>coalesce((SELECT sum(x.amount) FROM %I.monthly_finance_sources x WHERE x.settlement_id=m.id),0)
  OR -m.amount_usd<>coalesce((SELECT sum(p.signed_amount) FROM %I.financial_postings p WHERE p.operation_id=m.operation_id AND p.account=''WALLET'' AND p.currency_code=''USD''),0)
  OR NOT EXISTS(SELECT 1 FROM %I.financial_operations o WHERE o.id=m.operation_id AND o.partner_company_id=m.partner_company_id)
 )',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO invalid_count USING sid;
 IF invalid_count<>0 THEN RAISE EXCEPTION 'Monthly settlement must reconcile to source entries, Wallet journal and repayments.'; END IF;
 EXECUTE format('SELECT count(*) FROM %I.monthly_finance_sources x JOIN %I.monthly_finance_settlements m ON m.id=x.settlement_id JOIN %I.ledger_entries l ON l.id=x.ledger_entry_id JOIN %I.ledger_entries t ON t.id=x.transfer_entry_id WHERE m.id=$1 AND (l.partner_company_id<>m.partner_company_id OR t.partner_company_id<>m.partner_company_id OR l.currency_code<>m.currency_code OR t.currency_code<>m.currency_code OR l.signed_amount<x.amount OR t.signed_amount<>-x.amount OR t.type::text<>''MONTHLY_WALLET_TRANSFER'' OR t.booking_id IS DISTINCT FROM l.booking_id)',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO invalid_count USING sid;
 IF invalid_count<>0 THEN RAISE EXCEPTION 'Monthly source allocation ownership or amount mismatch.'; END IF;
 EXECUTE format('SELECT count(*) FROM %I.monthly_finance_repayments r JOIN %I.monthly_finance_settlements m ON m.id=r.settlement_id JOIN %I.financial_operations o ON o.id=r.operation_id WHERE m.id=$1 AND o.partner_company_id<>m.partner_company_id',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO invalid_count USING sid;
 IF invalid_count<>0 THEN RAISE EXCEPTION 'Monthly repayment ownership mismatch.'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER monthly_settlement_consistency AFTER INSERT OR UPDATE ON monthly_finance_settlements DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION monthly_finance_consistency();
CREATE CONSTRAINT TRIGGER monthly_source_consistency AFTER INSERT ON monthly_finance_sources DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION monthly_finance_consistency();
CREATE CONSTRAINT TRIGGER monthly_repayment_consistency AFTER INSERT ON monthly_finance_repayments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION monthly_finance_consistency();
