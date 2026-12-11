-- Allow debtor negative wallet balances for daily collection reconciliation and debt monitoring when no active holds exist
CREATE OR REPLACE FUNCTION wallet_financial_constraint() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid uuid; opid uuid; cash numeric; holds numeric; n integer; bad integer; source_row record; allocated numeric;
BEGIN
  IF TG_TABLE_NAME='financial_postings' THEN
    opid:=NEW.operation_id;
    EXECUTE format('SELECT partner_company_id FROM %I.financial_operations WHERE id=$1',TG_TABLE_SCHEMA) INTO pid USING opid;
  ELSIF TG_TABLE_NAME='financial_operations' THEN opid:=NEW.id; pid:=NEW.partner_company_id;
  ELSIF TG_TABLE_NAME='wallet_payment_attempts' THEN
    EXECUTE format('SELECT partner_company_id FROM %I.wallet_payout_requests WHERE id=$1',TG_TABLE_SCHEMA) INTO pid USING NEW.payout_request_id;
  ELSE pid:=NEW.partner_company_id; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(TG_TABLE_SCHEMA||':partner-finance'),hashtext(pid::text));
  IF opid IS NOT NULL THEN
    EXECUTE format('SELECT count(*) FROM %I.financial_postings WHERE operation_id=$1',TG_TABLE_SCHEMA) INTO n USING opid;
    EXECUTE format('SELECT count(*) FROM (SELECT currency_code FROM %I.financial_postings WHERE operation_id=$1 GROUP BY currency_code HAVING sum(signed_amount)<>0) x',TG_TABLE_SCHEMA) INTO bad USING opid;
    IF n<2 OR bad<>0 THEN RAISE EXCEPTION 'Financial operations must balance independently in every currency.'; END IF;
    EXECUTE format('SELECT count(*) FROM %I.financial_postings p JOIN %I.bookings b ON b.id=p.booking_id WHERE p.operation_id=$1 AND b.partner_company_id<>$2',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO bad USING opid,pid;
    IF bad<>0 THEN RAISE EXCEPTION 'A wallet posting cannot reference another Partner booking.'; END IF;
  END IF;
  EXECUTE format('SELECT coalesce(sum(p.signed_amount),0) FROM %I.financial_postings p JOIN %I.financial_operations o ON o.id=p.operation_id WHERE o.partner_company_id=$1 AND p.account=''WALLET''',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO cash USING pid;
  EXECUTE format('SELECT coalesce(sum(amount),0) FROM %I.wallet_reservations WHERE partner_company_id=$1 AND status=''ACTIVE''',TG_TABLE_SCHEMA) INTO holds USING pid;
  IF holds > 0 AND (cash < 0 OR cash < holds) THEN RAISE EXCEPTION 'Wallet funds cannot be over-reserved.'; END IF;
  EXECUTE format('SELECT count(*) FROM %I.booking_wallet_funding f WHERE f.partner_company_id=$1 AND f.captured_usd-f.refunded_usd-f.applied_usd<>(SELECT coalesce(sum(p.signed_amount),0) FROM %I.financial_postings p WHERE p.booking_id=f.booking_id AND p.account=''BOOKING_FUNDING'')',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO bad USING pid;
  IF bad<>0 THEN RAISE EXCEPTION 'Booking funding projections must match the immutable journal.'; END IF;
  EXECUTE format('SELECT count(*) FROM %I.wallet_payout_requests r WHERE r.partner_company_id=$1 AND r.status IN (''PENDING_REVIEW'',''APPROVED'',''AWAITING_PARTNER_CONFIRMATION'',''PROCESSING'',''RECONCILIATION_REQUIRED'') AND ((r.funding_source=''WALLET'' AND r.source_amount<>(SELECT coalesce(sum(h.amount),0) FROM %I.wallet_reservations h WHERE h.source_id=r.id AND h.source_type=''PAYOUT'' AND h.status=''ACTIVE'')) OR (r.funding_source=''FINANCE'' AND r.source_amount<>(SELECT coalesce(sum(a.amount),0) FROM %I.finance_allocations a WHERE a.source_id=r.id AND a.source_type=''PAYOUT'' AND a.state=''RESERVED'')))',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO bad USING pid;
  IF bad<>0 THEN RAISE EXCEPTION 'An unpaid withdrawal must retain its full funding reservation.'; END IF;
  EXECUTE format('SELECT count(*) FROM %I.wallet_payout_requests r LEFT JOIN %I.wallet_payment_attempts a ON a.payout_request_id=r.id LEFT JOIN %I.finance_receipts p ON p.id=a.receipt_id WHERE r.partner_company_id=$1 AND r.status=''PAID'' AND (a.status IS DISTINCT FROM ''PAID'' OR p.claimed_at IS NULL OR p.partner_company_id<>r.partner_company_id OR p.purpose<>''WALLET_PAYOUT'')',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO bad USING pid;
  IF bad<>0 THEN RAISE EXCEPTION 'Paid withdrawals require a finalized attempt and owned, claimed bank evidence.'; END IF;
  IF TG_TABLE_NAME='finance_allocations' THEN
   IF NEW.state IN ('RESERVED','CONSUMED','VERIFIED') THEN
    EXECUTE format('SELECT * FROM %I.ledger_entries WHERE id=$1 FOR UPDATE',TG_TABLE_SCHEMA) INTO source_row USING NEW.source_ledger_entry_id;
    IF source_row.partner_company_id<>pid OR source_row.currency_code<>NEW.currency_code OR source_row.signed_amount>=0 THEN
      RAISE EXCEPTION 'Finance credit allocation scope or currency is invalid.';
    END IF;
    EXECUTE format('SELECT coalesce(sum(amount),0) FROM %I.finance_allocations WHERE source_ledger_entry_id=$1 AND state IN (''RESERVED'',''CONSUMED'')',TG_TABLE_SCHEMA) INTO allocated USING NEW.source_ledger_entry_id;
    IF allocated> -source_row.signed_amount THEN RAISE EXCEPTION 'A Finance credit source cannot be spent twice.'; END IF;
    IF NEW.target_ledger_entry_id IS NOT NULL THEN
      EXECUTE format('SELECT * FROM %I.ledger_entries WHERE id=$1 FOR UPDATE',TG_TABLE_SCHEMA) INTO source_row USING NEW.target_ledger_entry_id;
      IF source_row.partner_company_id<>pid OR source_row.currency_code<>NEW.currency_code OR source_row.signed_amount<=0 THEN
        RAISE EXCEPTION 'Finance offset debt scope or currency is invalid.';
      END IF;
      EXECUTE format('SELECT coalesce(sum(amount),0) FROM %I.finance_allocations WHERE target_ledger_entry_id=$1 AND state=''CONSUMED''',TG_TABLE_SCHEMA) INTO allocated USING NEW.target_ledger_entry_id;
      IF allocated>source_row.signed_amount THEN RAISE EXCEPTION 'A Finance debt cannot be offset twice.'; END IF;
    END IF;
  END IF;
   END IF;
  IF TG_TABLE_NAME='wallet_top_up_requests' THEN
    EXECUTE format('SELECT count(*) FROM %I.finance_receipts WHERE id=$1 AND partner_company_id=$2 AND purpose=''WALLET_TOP_UP'' AND claimed_at IS NOT NULL AND expired_at IS NULL',TG_TABLE_SCHEMA) INTO n USING NEW.receipt_id,pid;
    IF n<>1 THEN RAISE EXCEPTION 'Top-up evidence must be owned and claimed atomically.'; END IF;
  END IF;
  RETURN NULL;
END;
$$;
