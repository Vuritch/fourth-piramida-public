CREATE TYPE "ledger_entry_type" AS ENUM (
  'BOOKING_B2B_CHARGE', 'FP_COLLECTION_APPLIED_TO_B2B', 'PARTNER_CREDIT',
  'PARTNER_PAYMENT', 'PARTNER_PAYOUT', 'REVERSAL'
);
CREATE TYPE "ledger_entry_origin" AS ENUM ('SYSTEM', 'PLATFORM_ADMIN', 'PARTNER_ADMIN');

CREATE TABLE "ledger_entries" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "partner_company_id" UUID NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "signed_amount" DECIMAL(14,2) NOT NULL,
  "type" "ledger_entry_type" NOT NULL,
  "source_entity_type" VARCHAR(64) NOT NULL,
  "source_entity_id" UUID NOT NULL,
  "booking_id" UUID,
  "posted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "origin" "ledger_entry_origin" NOT NULL,
  "created_by_user_id" UUID,
  "memo" VARCHAR(500),
  "reversal_of_id" UUID,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ledger_entries_reversal_of_id_key" UNIQUE ("reversal_of_id"),
  CONSTRAINT "ledger_entries_idempotency_key_key" UNIQUE ("idempotency_key"),
  CONSTRAINT "ledger_entries_amount_nonzero" CHECK ("signed_amount" <> 0),
  CONSTRAINT "ledger_entries_reversal_shape" CHECK (("type" = 'REVERSAL') = ("reversal_of_id" IS NOT NULL)),
  CONSTRAINT "ledger_entries_sign_by_type" CHECK (
    ("type" IN ('BOOKING_B2B_CHARGE', 'PARTNER_PAYOUT') AND "signed_amount" > 0) OR
    ("type" IN ('FP_COLLECTION_APPLIED_TO_B2B', 'PARTNER_CREDIT', 'PARTNER_PAYMENT') AND "signed_amount" < 0) OR
    "type" = 'REVERSAL'
  ),
  CONSTRAINT "ledger_entries_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ledger_entries_currency_code_fkey" FOREIGN KEY ("currency_code") REFERENCES "settlement_currencies"("code") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ledger_entries_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ledger_entries_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ledger_entries_reversal_of_id_fkey" FOREIGN KEY ("reversal_of_id") REFERENCES "ledger_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "ledger_entries_partner_company_id_currency_code_posted_at_idx"
  ON "ledger_entries"("partner_company_id", "currency_code", "posted_at");
CREATE INDEX "ledger_entries_booking_id_posted_at_idx"
  ON "ledger_entries"("booking_id", "posted_at");

CREATE FUNCTION "protect_ledger_entries"() RETURNS TRIGGER AS $$
DECLARE original RECORD;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'Posted ledger entries are immutable; post a reversal and correction.';
  END IF;
  IF NEW."type" = 'REVERSAL' THEN
    SELECT "partner_company_id", "currency_code", "signed_amount", "booking_id"
      INTO original FROM "ledger_entries" WHERE "id" = NEW."reversal_of_id";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The reversed ledger entry does not exist.';
    END IF;
    IF original."partner_company_id" <> NEW."partner_company_id" OR
      original."currency_code" <> NEW."currency_code" OR
      original."signed_amount" <> -NEW."signed_amount" OR
      original."booking_id" IS DISTINCT FROM NEW."booking_id" THEN
      RAISE EXCEPTION 'A reversal must exactly negate an entry in the same Partner, currency, and booking.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ledger_entries_insert_guard" BEFORE INSERT ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION "protect_ledger_entries"();
CREATE TRIGGER "ledger_entries_immutable_guard" BEFORE UPDATE OR DELETE ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION "protect_ledger_entries"();
