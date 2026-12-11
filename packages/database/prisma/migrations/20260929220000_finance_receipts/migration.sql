CREATE TABLE "finance_receipts" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "partner_company_id" UUID NOT NULL,
  "booking_id" UUID,
  "purpose" VARCHAR(20) NOT NULL,
  "collector" VARCHAR(20),
  "original_file_name" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(80) NOT NULL,
  "byte_size" INTEGER NOT NULL,
  "storage_key" VARCHAR(100) NOT NULL,
  "uploaded_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "claimed_at" TIMESTAMPTZ(3),
  CONSTRAINT "finance_receipts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "finance_receipts_storage_key_key" UNIQUE ("storage_key"),
  CONSTRAINT "finance_receipts_purpose_check" CHECK (
    ("purpose" = 'COLLECTION' AND "booking_id" IS NOT NULL AND "collector" IN ('PARTNER', 'FOURTH_PIRAMIDA')) OR
    ("purpose" = 'TRANSFER' AND "collector" IS NULL)
  ),
  CONSTRAINT "finance_receipts_size_check" CHECK ("byte_size" BETWEEN 1 AND 5242880),
  CONSTRAINT "finance_receipts_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "finance_receipts_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "finance_receipts_uploaded_by_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "finance_receipts_partner_company_id_purpose_created_at_idx" ON "finance_receipts"("partner_company_id", "purpose", "created_at");
CREATE INDEX "finance_receipts_booking_id_idx" ON "finance_receipts"("booking_id");
CREATE UNIQUE INDEX "booking_customer_collections_receipt_storage_key_unique" ON "booking_customer_collections"("receipt_storage_key") WHERE "receipt_storage_key" IS NOT NULL;
CREATE UNIQUE INDEX "partner_money_transfers_receipt_storage_key_unique" ON "partner_money_transfers"("receipt_storage_key") WHERE "receipt_storage_key" IS NOT NULL;
CREATE FUNCTION "protect_finance_receipts"() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."claimed_at" IS NULL AND NEW."claimed_at" IS NOT NULL AND
    (to_jsonb(NEW) - 'claimed_at') = (to_jsonb(OLD) - 'claimed_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Finance receipt evidence is immutable.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "finance_receipts_immutable_guard" BEFORE UPDATE OR DELETE ON "finance_receipts"
  FOR EACH ROW EXECUTE FUNCTION "protect_finance_receipts"();
