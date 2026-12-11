BEGIN;
ALTER TABLE finance_receipts ADD COLUMN fingerprint VARCHAR(64);
CREATE TABLE bank_payment_evidence (
 id UUID PRIMARY KEY DEFAULT uuidv7(), partner_company_id UUID NOT NULL REFERENCES partner_companies(id),
 reference VARCHAR(160) NOT NULL, reference_key VARCHAR(160) NOT NULL, fingerprint VARCHAR(64),
 currency_code CHAR(3) NOT NULL REFERENCES settlement_currencies(code), received_amount DECIMAL(14,2) NOT NULL CHECK(received_amount>0),
 verified_by_user_id UUID NOT NULL REFERENCES "user"(id), separate_payment_note VARCHAR(1000),
 created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX bank_payment_evidence_reference_key_idx ON bank_payment_evidence(reference_key);
CREATE INDEX bank_payment_evidence_fingerprint_idx ON bank_payment_evidence(fingerprint);
CREATE INDEX bank_payment_evidence_partner_created_idx ON bank_payment_evidence(partner_company_id,created_at);
CREATE TABLE bank_payment_allocations (
 id UUID PRIMARY KEY DEFAULT uuidv7(), evidence_id UUID NOT NULL REFERENCES bank_payment_evidence(id),
 source_type VARCHAR(40) NOT NULL, source_id UUID NOT NULL, amount DECIMAL(14,2) NOT NULL CHECK(amount>0),
 allocated_by_user_id UUID NOT NULL REFERENCES "user"(id), created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
 UNIQUE(source_type,source_id)
);
CREATE INDEX bank_payment_allocations_evidence_id_idx ON bank_payment_allocations(evidence_id);
CREATE FUNCTION guard_bank_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total NUMERIC; used NUMERIC;
BEGIN
 SELECT received_amount INTO total FROM bank_payment_evidence WHERE id=NEW.evidence_id FOR UPDATE;
 SELECT coalesce(sum(amount),0) INTO used FROM bank_payment_allocations WHERE evidence_id=NEW.evidence_id;
 IF total IS NULL OR used+NEW.amount>total THEN RAISE EXCEPTION 'Bank payment allocation exceeds verified receipt.'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bank_allocation_cap BEFORE INSERT ON bank_payment_allocations FOR EACH ROW EXECUTE FUNCTION guard_bank_allocation();
CREATE TRIGGER bank_payment_evidence_immutable BEFORE UPDATE OR DELETE ON bank_payment_evidence FOR EACH ROW EXECUTE FUNCTION protect_dispute_evidence();
CREATE TRIGGER bank_payment_allocations_immutable BEFORE UPDATE OR DELETE ON bank_payment_allocations FOR EACH ROW EXECUTE FUNCTION protect_dispute_evidence();
DO $$ DECLARE s TEXT:=current_schema(); BEGIN
 EXECUTE format('ALTER FUNCTION %I.guard_bank_allocation() SET search_path = %I, pg_catalog',s,s);
END $$;
COMMIT;
