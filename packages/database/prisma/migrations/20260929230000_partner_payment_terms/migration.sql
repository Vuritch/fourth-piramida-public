CREATE TYPE "partner_payment_term_mode" AS ENUM (
  'WEEKLY', 'EVERY_14_DAYS', 'MONTHLY', 'DAYS_AFTER_STATEMENT', 'DAYS_AFTER_COMPLETION'
);
CREATE TABLE "partner_payment_term_versions" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "partner_company_id" UUID NOT NULL,
  "mode" "partner_payment_term_mode" NOT NULL,
  "offset_days" INTEGER,
  "reason" VARCHAR(500) NOT NULL,
  "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by_user_id" UUID NOT NULL,
  CONSTRAINT "partner_payment_term_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_payment_term_versions_offset_check" CHECK (
    ("mode" IN ('DAYS_AFTER_STATEMENT', 'DAYS_AFTER_COMPLETION') AND "offset_days" BETWEEN 0 AND 365) OR
    ("mode" IN ('WEEKLY', 'EVERY_14_DAYS', 'MONTHLY') AND "offset_days" IS NULL)
  ),
  CONSTRAINT "partner_payment_term_versions_reason_check" CHECK (length(trim("reason")) BETWEEN 10 AND 500),
  CONSTRAINT "partner_payment_term_versions_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_payment_term_versions_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "partner_payment_term_versions_partner_company_id_effective_from_id_idx" ON "partner_payment_term_versions"("partner_company_id", "effective_from", "id");
CREATE FUNCTION "protect_partner_payment_term_versions"() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Payment term versions are immutable.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "partner_payment_term_versions_immutable_guard" BEFORE UPDATE OR DELETE ON "partner_payment_term_versions"
  FOR EACH ROW EXECUTE FUNCTION "protect_partner_payment_term_versions"();
