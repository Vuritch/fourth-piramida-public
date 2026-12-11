-- Fair, restart-safe completion scheduling. Existing bookings remain immediately eligible.
ALTER TABLE bookings ADD COLUMN financial_completion_attempted_at TIMESTAMPTZ(3),
  ADD COLUMN financial_completion_next_attempt_at TIMESTAMPTZ(3);
CREATE INDEX booking_financial_retry_idx ON bookings (financial_completion_attempted_at NULLS FIRST, id)
  WHERE approval_status='CONFIRMED' AND completion_status='COMPLETED' AND exception_status='NONE' AND financial_posted_at IS NULL;

-- Queue one final-state check per settlement/transaction instead of rescanning
-- every source once for every inserted source. SET CONSTRAINTS ... IMMEDIATE is
-- supported: the checked row is deleted and subsequent writes enqueue it again.
CREATE TABLE monthly_finance_validation_work (
  transaction_id BIGINT NOT NULL,
  settlement_id UUID NOT NULL,
  PRIMARY KEY (transaction_id, settlement_id)
);
CREATE FUNCTION enqueue_monthly_finance_validation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sid uuid;
BEGIN
  IF TG_TABLE_NAME='monthly_finance_settlements' THEN sid:=NEW.id; ELSE sid:=NEW.settlement_id; END IF;
  EXECUTE format('INSERT INTO %I.monthly_finance_validation_work(transaction_id,settlement_id) VALUES (txid_current(),$1) ON CONFLICT DO NOTHING',TG_TABLE_SCHEMA) USING sid;
  RETURN NULL;
END $$;

-- Reuse all existing ownership, amount, journal and repayment checks. The
-- validation work record has settlement_id, the same input as source records.
CREATE FUNCTION validate_queued_monthly_finance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE invalid_count integer;
BEGIN
  EXECUTE format('SELECT count(*) FROM %I.monthly_finance_settlements m WHERE m.id=$1 AND (
    m.remaining_overdue_usd<>m.initial_overdue_usd-coalesce((SELECT sum(r.amount_usd) FROM %I.monthly_finance_repayments r WHERE r.settlement_id=m.id),0)
    OR m.amount<>coalesce((SELECT sum(x.amount) FROM %I.monthly_finance_sources x WHERE x.settlement_id=m.id),0)
    OR -m.amount_usd<>coalesce((SELECT sum(p.signed_amount) FROM %I.financial_postings p WHERE p.operation_id=m.operation_id AND p.account=''WALLET'' AND p.currency_code=''USD''),0)
    OR NOT EXISTS(SELECT 1 FROM %I.financial_operations o WHERE o.id=m.operation_id AND o.partner_company_id=m.partner_company_id)
  )',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO invalid_count USING NEW.settlement_id;
  IF invalid_count<>0 THEN RAISE EXCEPTION 'Monthly settlement must reconcile to source entries, Wallet journal and repayments.'; END IF;
  EXECUTE format('SELECT count(*) FROM %I.monthly_finance_sources x JOIN %I.monthly_finance_settlements m ON m.id=x.settlement_id JOIN %I.ledger_entries l ON l.id=x.ledger_entry_id JOIN %I.ledger_entries t ON t.id=x.transfer_entry_id WHERE m.id=$1 AND (l.partner_company_id<>m.partner_company_id OR t.partner_company_id<>m.partner_company_id OR l.currency_code<>m.currency_code OR t.currency_code<>m.currency_code OR l.signed_amount<x.amount OR t.signed_amount<>-x.amount OR t.type::text<>''MONTHLY_WALLET_TRANSFER'' OR t.booking_id IS DISTINCT FROM l.booking_id)',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO invalid_count USING NEW.settlement_id;
  IF invalid_count<>0 THEN RAISE EXCEPTION 'Monthly source allocation ownership or amount mismatch.'; END IF;
  EXECUTE format('SELECT count(*) FROM %I.monthly_finance_repayments r JOIN %I.monthly_finance_settlements m ON m.id=r.settlement_id JOIN %I.financial_operations o ON o.id=r.operation_id WHERE m.id=$1 AND o.partner_company_id<>m.partner_company_id',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO invalid_count USING NEW.settlement_id;
  IF invalid_count<>0 THEN RAISE EXCEPTION 'Monthly repayment ownership mismatch.'; END IF;
  EXECUTE format('DELETE FROM %I.monthly_finance_validation_work WHERE transaction_id=$1 AND settlement_id=$2',TG_TABLE_SCHEMA) USING NEW.transaction_id,NEW.settlement_id;
  RETURN NULL;
END $$;
DROP TRIGGER monthly_settlement_consistency ON monthly_finance_settlements;
DROP TRIGGER monthly_source_consistency ON monthly_finance_sources;
DROP TRIGGER monthly_repayment_consistency ON monthly_finance_repayments;
CREATE TRIGGER monthly_settlement_enqueue AFTER INSERT OR UPDATE ON monthly_finance_settlements FOR EACH ROW EXECUTE FUNCTION enqueue_monthly_finance_validation();
CREATE TRIGGER monthly_source_enqueue AFTER INSERT ON monthly_finance_sources FOR EACH ROW EXECUTE FUNCTION enqueue_monthly_finance_validation();
CREATE TRIGGER monthly_repayment_enqueue AFTER INSERT ON monthly_finance_repayments FOR EACH ROW EXECUTE FUNCTION enqueue_monthly_finance_validation();
CREATE CONSTRAINT TRIGGER monthly_finance_final_consistency AFTER INSERT ON monthly_finance_validation_work DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_queued_monthly_finance();
