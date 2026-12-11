CREATE TYPE "booking_approval_status" AS ENUM (
  'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'RESUBMITTED', 'CONFIRMED', 'REJECTED'
);
CREATE TYPE "booking_completion_status" AS ENUM ('NOT_READY', 'READY_TO_COMPLETE', 'COMPLETED');
CREATE TYPE "booking_exception_status" AS ENUM ('NONE', 'CANCELLED', 'NO_SHOW');
CREATE SEQUENCE "booking_reference_sequence" AS BIGINT START WITH 1 INCREMENT BY 1;
CREATE TABLE "bookings" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "official_reference" VARCHAR(40),
  "partner_company_id" UUID NOT NULL,
  "product_id" UUID,
  "approval_status" "booking_approval_status" NOT NULL DEFAULT 'DRAFT',
  "completion_status" "booking_completion_status" NOT NULL DEFAULT 'NOT_READY',
  "exception_status" "booking_exception_status" NOT NULL DEFAULT 'NONE',
  "service_date" DATE,
  "departure_local_time" VARCHAR(5),
  "adult_count" INTEGER NOT NULL DEFAULT 0,
  "child_count" INTEGER NOT NULL DEFAULT 0,
  "infant_count" INTEGER NOT NULL DEFAULT 0,
  "lead_guest_name" VARCHAR(200),
  "lead_guest_phone" VARCHAR(50),
  "lead_guest_email" VARCHAR(320),
  "partner_reference" VARCHAR(100),
  "notes" TEXT,
  "customer_currency_code" CHAR(3),
  "customer_selling_amount" DECIMAL(14,2),
  "settlement_currency_code" CHAR(3),
  "version" INTEGER NOT NULL DEFAULT 0,
  "created_by_user_id" UUID NOT NULL,
  "updated_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bookings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bookings_passengers_check" CHECK (
    "adult_count" >= 0 AND "child_count" >= 0 AND "infant_count" >= 0
  ),
  CONSTRAINT "bookings_departure_check" CHECK (
    "departure_local_time" IS NULL OR
    ("service_date" IS NOT NULL AND "departure_local_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  ),
  CONSTRAINT "bookings_money_check" CHECK (
    "customer_selling_amount" IS NULL OR "customer_selling_amount" >= 0
  ),
  CONSTRAINT "bookings_customer_currency_check" CHECK (
    "customer_currency_code" IS NULL OR "customer_currency_code" ~ '^[A-Z]{3}$'
  ),
  CONSTRAINT "bookings_settlement_currency_check" CHECK (
    "settlement_currency_code" IS NULL OR "settlement_currency_code" ~ '^[A-Z]{3}$'
  ),
  CONSTRAINT "bookings_draft_reference_check" CHECK (
    "approval_status" <> 'DRAFT' OR "official_reference" IS NULL
  )
);
CREATE UNIQUE INDEX "bookings_official_reference_key" ON "bookings"("official_reference");
CREATE INDEX "bookings_partner_status_updated_idx" ON "bookings"("partner_company_id", "approval_status", "updated_at");
CREATE INDEX "bookings_product_date_idx" ON "bookings"("product_id", "service_date");
CREATE INDEX "bookings_status_date_idx" ON "bookings"("approval_status", "service_date");
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_partner_company_id_fkey"
  FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_updated_by_user_id_fkey"
  FOREIGN KEY ("updated_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
