CREATE OR REPLACE FUNCTION "protect_partner_statement_snapshots"() RETURNS TRIGGER AS $$
BEGIN
  IF ROW(NEW."partner_company_id", NEW."currency_code", NEW."period_start", NEW."period_end",
    NEW."opening_balance", NEW."closing_balance", NEW."prepared_at", NEW."prepared_by_user_id")
    IS DISTINCT FROM ROW(OLD."partner_company_id", OLD."currency_code", OLD."period_start", OLD."period_end",
    OLD."opening_balance", OLD."closing_balance", OLD."prepared_at", OLD."prepared_by_user_id") THEN
    RAISE EXCEPTION 'Statement financial snapshots are immutable.';
  END IF;
  IF OLD."status" IN ('CLOSED', 'VOIDED') THEN
    RAISE EXCEPTION 'Closed and voided statements are immutable.';
  END IF;
  IF NOT (
    OLD."status" = 'PREPARED' AND NEW."status" IN ('AWAITING_PARTNER_REVIEW', 'VOIDED') OR
    OLD."status" = 'AWAITING_PARTNER_REVIEW' AND NEW."status" IN ('DISPUTED', 'CLOSED') OR
    OLD."status" = 'DISPUTED' AND NEW."status" = 'RESOLVED' OR
    OLD."status" = 'RESOLVED' AND NEW."status" = 'CLOSED'
  ) THEN
    RAISE EXCEPTION 'Invalid statement review transition.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
