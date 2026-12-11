BEGIN;
ALTER TABLE dispute_events ADD COLUMN request_id UUID, ADD COLUMN request_hash VARCHAR(64);
CREATE UNIQUE INDEX dispute_events_actor_request_key ON dispute_events(dispute_id,actor_id,request_id);
CREATE INDEX disputes_correction_ledger_entry_id_idx ON disputes(correction_ledger_entry_id);
CREATE INDEX bank_payment_evidence_verified_by_user_id_idx ON bank_payment_evidence(verified_by_user_id);
CREATE INDEX bank_payment_evidence_currency_code_idx ON bank_payment_evidence(currency_code);
CREATE INDEX bank_payment_allocations_allocated_by_user_id_idx ON bank_payment_allocations(allocated_by_user_id);
CREATE FUNCTION guard_bank_payment_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.fingerprint IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':bank-proof:' || NEW.fingerprint,0));
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':bank-reference:' || NEW.reference_key,0));
 IF EXISTS(SELECT 1 FROM bank_payment_evidence e WHERE
   (NEW.reference_key<>'' AND e.reference_key=NEW.reference_key) OR
   (NEW.fingerprint IS NOT NULL AND e.fingerprint=NEW.fingerprint)) AND length(trim(coalesce(NEW.separate_payment_note,'')))<10 THEN
   RAISE EXCEPTION 'Matching bank evidence requires allocation of the existing receipt or documented separate-payment verification.';
 END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE s TEXT:=current_schema(); BEGIN
 EXECUTE format('ALTER FUNCTION %I.guard_bank_payment_evidence() SET search_path = %I, pg_catalog',s,s);
END $$;
CREATE TRIGGER bank_payment_evidence_duplicate_guard BEFORE INSERT ON bank_payment_evidence FOR EACH ROW EXECUTE FUNCTION guard_bank_payment_evidence();
ALTER TABLE bank_payment_allocations ADD COLUMN reversal_of_id UUID UNIQUE REFERENCES bank_payment_allocations(id);
ALTER TABLE bank_payment_allocations DROP CONSTRAINT bank_payment_allocations_amount_check;
ALTER TABLE bank_payment_allocations ADD CONSTRAINT bank_payment_allocations_amount_check CHECK(amount<>0);
CREATE OR REPLACE FUNCTION guard_bank_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total NUMERIC; used NUMERIC; original bank_payment_allocations%ROWTYPE;
BEGIN
 SELECT received_amount INTO total FROM bank_payment_evidence WHERE id=NEW.evidence_id FOR UPDATE;
 SELECT coalesce(sum(amount),0) INTO used FROM bank_payment_allocations WHERE evidence_id=NEW.evidence_id;
 IF NEW.reversal_of_id IS NOT NULL THEN
   SELECT * INTO original FROM bank_payment_allocations WHERE id=NEW.reversal_of_id;
   IF original.id IS NULL OR original.amount<=0 OR original.evidence_id<>NEW.evidence_id OR NEW.amount<>-original.amount THEN
     RAISE EXCEPTION 'Release must exactly reverse an original payment allocation.';
   END IF;
 ELSIF NEW.amount<=0 THEN RAISE EXCEPTION 'A new payment allocation must be positive.';
 END IF;
 IF total IS NULL OR used+NEW.amount>total OR used+NEW.amount<0 THEN RAISE EXCEPTION 'Bank payment allocation exceeds verified receipt.'; END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE s TEXT:=current_schema(); BEGIN
 EXECUTE format('ALTER FUNCTION %I.guard_bank_allocation() SET search_path = %I, pg_catalog',s,s);
END $$;
COMMIT;
