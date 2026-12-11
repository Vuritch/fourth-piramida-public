CREATE TABLE "payment_reminders" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "partner_company_id" UUID NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "due_date" DATE NOT NULL,
  "stage" VARCHAR(20) NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_reminders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_reminders_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "payment_reminders_stage_check" CHECK ("stage" IN ('DUE_SOON_3', 'DUE_TODAY', 'OVERDUE_3', 'OVERDUE_7', 'OVERDUE_14')),
  CONSTRAINT "payment_reminders_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "payment_reminders_partner_company_id_currency_code_due_date_stage_key" ON "payment_reminders"("partner_company_id", "currency_code", "due_date", "stage");
CREATE INDEX "payment_reminders_partner_company_id_created_at_idx" ON "payment_reminders"("partner_company_id", "created_at");
CREATE FUNCTION "protect_payment_reminders"() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Payment reminder snapshots are immutable.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "payment_reminders_immutable_guard" BEFORE UPDATE OR DELETE ON "payment_reminders"
  FOR EACH ROW EXECUTE FUNCTION "protect_payment_reminders"();
