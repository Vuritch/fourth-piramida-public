CREATE TABLE "booking_customer_collection_conversions" (
  "collection_id" UUID PRIMARY KEY,
  "source_signed_amount" DECIMAL(14,2) NOT NULL,
  "source_currency_code" CHAR(3) NOT NULL,
  "settlement_signed_amount" DECIMAL(14,2) NOT NULL,
  "settlement_currency_code" CHAR(3) NOT NULL,
  "units_per_source" DECIMAL(18,8) NOT NULL,
  "reason" VARCHAR(1000) NOT NULL,
  "approved_by_user_id" UUID NOT NULL,
  "approved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "booking_customer_collection_conversions_collection_id_fkey"
    FOREIGN KEY ("collection_id") REFERENCES "booking_customer_collections"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_customer_collection_conversions_approved_by_user_id_fkey"
    FOREIGN KEY ("approved_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_collection_conversion_rate_positive" CHECK ("units_per_source" > 0),
  CONSTRAINT "booking_collection_conversion_currency_distinct" CHECK ("source_currency_code" <> "settlement_currency_code"),
  CONSTRAINT "booking_collection_conversion_amount_sign" CHECK (
    ("source_signed_amount" > 0 AND "settlement_signed_amount" > 0) OR
    ("source_signed_amount" < 0 AND "settlement_signed_amount" < 0)
  )
);

CREATE INDEX "booking_customer_collection_conversions_approved_at_idx"
  ON "booking_customer_collection_conversions"("approved_at");

CREATE FUNCTION prevent_collection_conversion_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Posted customer collection conversions are immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER booking_collection_conversion_immutable
  BEFORE UPDATE OR DELETE ON "booking_customer_collection_conversions"
  FOR EACH ROW EXECUTE FUNCTION prevent_collection_conversion_mutation();
