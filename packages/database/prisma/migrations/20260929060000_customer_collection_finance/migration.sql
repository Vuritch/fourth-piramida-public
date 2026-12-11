ALTER TABLE bookings
  ADD COLUMN declared_partner_collection_amount decimal(14,2),
  ADD COLUMN expected_fp_collection_amount decimal(14,2),
  ADD CONSTRAINT bookings_collection_declarations_nonnegative CHECK (
    (declared_partner_collection_amount IS NULL OR declared_partner_collection_amount >= 0)
    AND (expected_fp_collection_amount IS NULL OR expected_fp_collection_amount >= 0));

CREATE TABLE payment_methods (
  code varchar(50) PRIMARY KEY,
  name varchar(100) NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  for_customer_collection boolean NOT NULL DEFAULT true,
  for_partner_payment boolean NOT NULL DEFAULT false,
  for_partner_payout boolean NOT NULL DEFAULT false,
  requires_reference boolean NOT NULL DEFAULT false,
  requires_receipt boolean NOT NULL DEFAULT false,
  created_by_user_id uuid NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TYPE booking_customer_collector AS ENUM ('PARTNER', 'FOURTH_PIRAMIDA');
CREATE TYPE booking_customer_collection_kind AS ENUM ('PAYMENT', 'REFUND', 'REVERSAL');
CREATE TABLE booking_customer_collections (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  collector booking_customer_collector NOT NULL,
  kind booking_customer_collection_kind NOT NULL,
  signed_amount decimal(14,2) NOT NULL CHECK (signed_amount <> 0),
  currency_code char(3) NOT NULL,
  method_code varchar(50) NOT NULL REFERENCES payment_methods(code) ON DELETE RESTRICT,
  occurred_at timestamptz(3) NOT NULL,
  reference varchar(160),
  note varchar(1000),
  receipt_storage_key varchar(200),
  reversal_of_id uuid UNIQUE REFERENCES booking_customer_collections(id) ON DELETE RESTRICT,
  recorded_by_user_id uuid NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX booking_customer_collections_booking_id_created_at_idx
  ON booking_customer_collections(booking_id, created_at);
CREATE INDEX booking_customer_collections_collector_currency_code_occurred_at_idx
  ON booking_customer_collections(collector, currency_code, occurred_at);

CREATE FUNCTION validate_booking_customer_collection() RETURNS trigger AS $$
DECLARE original booking_customer_collections%ROWTYPE;
BEGIN
  IF NEW.kind = 'PAYMENT' AND (NEW.signed_amount <= 0 OR NEW.reversal_of_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Customer payment must be positive and cannot reverse another entry';
  END IF;
  IF NEW.kind = 'REFUND' AND (NEW.signed_amount >= 0 OR NEW.reversal_of_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Customer refund must be negative and cannot reverse another entry';
  END IF;
  IF NEW.kind = 'REVERSAL' THEN
    IF NEW.reversal_of_id IS NULL THEN RAISE EXCEPTION 'Reversal target required'; END IF;
    SELECT * INTO original FROM booking_customer_collections WHERE id = NEW.reversal_of_id;
    IF NOT FOUND OR original.kind = 'REVERSAL' OR original.booking_id <> NEW.booking_id
      OR original.collector <> NEW.collector OR original.currency_code <> NEW.currency_code
      OR original.signed_amount <> -NEW.signed_amount THEN
      RAISE EXCEPTION 'Customer collection reversal must exactly negate the original';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER booking_customer_collections_insert_guard BEFORE INSERT ON booking_customer_collections
  FOR EACH ROW EXECUTE FUNCTION validate_booking_customer_collection();

CREATE FUNCTION reject_booking_customer_collection_mutation() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'Customer collection records are immutable'; END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER booking_customer_collections_immutable_guard BEFORE UPDATE OR DELETE ON booking_customer_collections
  FOR EACH ROW EXECUTE FUNCTION reject_booking_customer_collection_mutation();
CREATE TRIGGER booking_customer_collections_truncate_guard BEFORE TRUNCATE ON booking_customer_collections
  FOR EACH STATEMENT EXECUTE FUNCTION reject_booking_customer_collection_mutation();

CREATE TYPE booking_financial_review_status AS ENUM ('PENDING', 'RESOLVED');
CREATE TABLE booking_financial_reviews (
  booking_id uuid PRIMARY KEY REFERENCES bookings(id) ON DELETE RESTRICT,
  status booking_financial_review_status NOT NULL DEFAULT 'PENDING',
  reason_codes text[] NOT NULL,
  note varchar(1000),
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at timestamptz(3),
  resolved_by_user_id uuid REFERENCES "user"(id) ON DELETE RESTRICT
);
CREATE INDEX booking_financial_reviews_status_created_at_idx ON booking_financial_reviews(status, created_at);

CREATE TYPE partner_money_transfer_kind AS ENUM ('PAYMENT', 'PAYOUT');
CREATE TABLE partner_money_transfers (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  partner_company_id uuid NOT NULL REFERENCES partner_companies(id) ON DELETE RESTRICT,
  booking_id uuid REFERENCES bookings(id) ON DELETE RESTRICT,
  kind partner_money_transfer_kind NOT NULL,
  amount decimal(14,2) NOT NULL CHECK (amount > 0),
  currency_code char(3) NOT NULL,
  method_code varchar(50) NOT NULL REFERENCES payment_methods(code) ON DELETE RESTRICT,
  occurred_at timestamptz(3) NOT NULL,
  reference varchar(160),
  note varchar(1000),
  receipt_storage_key varchar(200),
  recorded_by_user_id uuid NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX partner_money_transfers_partner_company_id_currency_code_occurred_at_idx
  ON partner_money_transfers(partner_company_id, currency_code, occurred_at);
CREATE INDEX partner_money_transfers_booking_id_idx ON partner_money_transfers(booking_id);
CREATE TRIGGER partner_money_transfers_immutable_guard BEFORE UPDATE OR DELETE ON partner_money_transfers
  FOR EACH ROW EXECUTE FUNCTION reject_booking_customer_collection_mutation();
CREATE TRIGGER partner_money_transfers_truncate_guard BEFORE TRUNCATE ON partner_money_transfers
  FOR EACH STATEMENT EXECUTE FUNCTION reject_booking_customer_collection_mutation();
