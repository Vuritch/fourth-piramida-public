ALTER TABLE "partner_companies"
  ADD COLUMN "country" VARCHAR(100),
  ADD COLUMN "city" VARCHAR(100),
  ADD COLUMN "business_type" VARCHAR(100),
  ADD COLUMN "website" VARCHAR(255),
  ADD COLUMN "contact_name" VARCHAR(200),
  ADD COLUMN "contact_email" VARCHAR(320),
  ADD COLUMN "contact_phone" VARCHAR(50),
  ADD COLUMN "preferred_settlement_currency" CHAR(3),
  ADD COLUMN "estimated_monthly_volume" VARCHAR(100),
  ADD COLUMN "application_notes" VARCHAR(1000);

ALTER TABLE "partner_companies"
  ADD CONSTRAINT "partner_companies_preferred_currency_check"
  CHECK ("preferred_settlement_currency" IS NULL OR "preferred_settlement_currency" ~ '^[A-Z]{3}$');
