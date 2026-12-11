-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ledger_entry_type" ADD VALUE 'FINANCE_TO_WALLET';
ALTER TYPE "ledger_entry_type" ADD VALUE 'FINANCE_WITHDRAWAL';
ALTER TYPE "ledger_entry_type" ADD VALUE 'PAYOUT_FEE';
ALTER TYPE "ledger_entry_type" ADD VALUE 'WALLET_SETTLEMENT';
ALTER TYPE "ledger_entry_type" ADD VALUE 'WALLET_SETTLEMENT_CORRECTION';
ALTER TYPE "ledger_entry_type" ADD VALUE 'WALLET_RECOVERY_DEBT';
ALTER TYPE "ledger_entry_type" ADD VALUE 'WALLET_RECOVERY_PAYMENT';
ALTER TYPE "ledger_entry_type" ADD VALUE 'FINANCE_RETURN_CREDIT';

-- CreateTable
CREATE TABLE "partner_wallets" (
    "partner_company_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_wallets_pkey" PRIMARY KEY ("partner_company_id")
);

-- CreateTable
CREATE TABLE "wallet_policy_versions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "mode" VARCHAR(20) NOT NULL,
    "actor_id" UUID NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_wallet_policy_versions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "partner_company_id" UUID NOT NULL,
    "mode" VARCHAR(20) NOT NULL,
    "actor_id" UUID NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_wallet_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_operations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "partner_company_id" UUID NOT NULL,
    "action" VARCHAR(50) NOT NULL,
    "request_id" UUID NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "business_key" VARCHAR(200) NOT NULL,
    "actor_id" UUID,
    "source_type" VARCHAR(40) NOT NULL,
    "source_id" UUID NOT NULL,
    "reversal_of_id" UUID,
    "reason" VARCHAR(1000) NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "financial_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_postings" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "operation_id" UUID NOT NULL,
    "account" VARCHAR(40) NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "signed_amount" DECIMAL(14,2) NOT NULL,
    "booking_id" UUID,

    CONSTRAINT "financial_postings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_reservations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "partner_company_id" UUID NOT NULL,
    "source_type" VARCHAR(20) NOT NULL,
    "source_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_reservation_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "reservation_id" UUID NOT NULL,
    "action" VARCHAR(20) NOT NULL,
    "before_amount" DECIMAL(14,2) NOT NULL,
    "after_amount" DECIMAL(14,2) NOT NULL,
    "actor_id" UUID,
    "reason" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_reservation_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_payment_methods" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "name" VARCHAR(100) NOT NULL,
    "kind" VARCHAR(25) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "draft" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_payment_methods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_payment_method_revisions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "method_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" VARCHAR(25) NOT NULL,
    "currencies" TEXT[],
    "details" JSONB NOT NULL,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_payment_method_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_top_up_requests" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "partner_company_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "method_revision_id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "reference" VARCHAR(160) NOT NULL,
    "reference_key" VARCHAR(64) NOT NULL,
    "payment_date" TIMESTAMPTZ(3),
    "note" VARCHAR(1000),
    "status" VARCHAR(25) NOT NULL DEFAULT 'PENDING_REVIEW',
    "version" INTEGER NOT NULL DEFAULT 0,
    "credited_usd" DECIMAL(14,2),
    "decision_operation_id" UUID,
    "review" JSONB,
    "submitted_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_top_up_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_receipt_fingerprints" (
    "receipt_id" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,

    CONSTRAINT "wallet_receipt_fingerprints_pkey" PRIMARY KEY ("receipt_id")
);

-- CreateTable
CREATE TABLE "wallet_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "partner_company_id" UUID,
    "source_type" VARCHAR(40) NOT NULL,
    "source_id" UUID NOT NULL,
    "action" VARCHAR(60) NOT NULL,
    "actor_id" UUID,
    "reason" VARCHAR(1000) NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_quotes" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "partner_company_id" UUID NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "payload" JSONB NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_destinations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "partner_company_id" UUID NOT NULL,
    "label" VARCHAR(100) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "safety_revoked" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_destinations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_destination_revisions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "destination_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "masked_label" VARCHAR(160) NOT NULL,
    "currencies" TEXT[],
    "encrypted_details" TEXT NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "verified_by_id" UUID,
    "verification_note" VARCHAR(1000),
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_destination_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_payout_routes" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "name" VARCHAR(100) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "wallet_payout_routes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_payout_route_revisions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "route_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "source_currency" CHAR(3) NOT NULL,
    "payout_currency" CHAR(3) NOT NULL,
    "fixed_fee" DECIMAL(14,2) NOT NULL,
    "percent_fee" DECIMAL(7,4) NOT NULL,
    "zero_fees_confirmed" BOOLEAN NOT NULL,
    "actor_id" UUID NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_payout_route_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_payout_requests" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "partner_company_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "funding_source" VARCHAR(10) NOT NULL,
    "source_amount" DECIMAL(14,2) NOT NULL,
    "source_currency" CHAR(3) NOT NULL,
    "payout_amount" DECIMAL(14,2) NOT NULL,
    "payout_currency" CHAR(3) NOT NULL,
    "fee_amount" DECIMAL(14,2) NOT NULL,
    "destination_revision_id" UUID NOT NULL,
    "terms" JSONB NOT NULL,
    "proposed_terms" JSONB,
    "status" VARCHAR(35) NOT NULL DEFAULT 'PENDING_REVIEW',
    "version" INTEGER NOT NULL DEFAULT 0,
    "note" VARCHAR(1000),
    "submitted_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_payout_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_payment_attempts" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "payout_request_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PROCESSING',
    "version" INTEGER NOT NULL DEFAULT 0,
    "external_reference" VARCHAR(160),
    "occurred_at" TIMESTAMPTZ(3),
    "paid_amount" DECIMAL(14,2),
    "paid_currency" CHAR(3),
    "receipt_id" UUID,
    "operation_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_payment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_allocations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "partner_company_id" UUID NOT NULL,
    "source_ledger_entry_id" UUID NOT NULL,
    "target_ledger_entry_id" UUID,
    "source_type" VARCHAR(25) NOT NULL,
    "source_id" UUID NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "state" VARCHAR(20) NOT NULL DEFAULT 'RESERVED',
    "operation_id" UUID,
    "actor_id" UUID,
    "reason" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_recovery_cases" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "partner_company_id" UUID NOT NULL,
    "source_key" VARCHAR(200) NOT NULL,
    "recovered_usd" DECIMAL(14,2) NOT NULL,
    "outstanding_usd" DECIMAL(14,2) NOT NULL,
    "debt_ledger_entry_id" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 0,
    "reason" VARCHAR(1000) NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_recovery_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_wallet_funding" (
    "booking_id" UUID NOT NULL,
    "partner_company_id" UUID NOT NULL,
    "source" VARCHAR(10) NOT NULL,
    "policy" JSONB NOT NULL,
    "captured_usd" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "refunded_usd" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "applied_usd" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "applied_settlement_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_wallet_funding_pkey" PRIMARY KEY ("booking_id")
);

-- CreateIndex
CREATE INDEX "wallet_policy_versions_created_at_id_idx" ON "wallet_policy_versions"("created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "partner_wallet_policy_versions_partner_company_id_created_a_idx" ON "partner_wallet_policy_versions"("partner_company_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "financial_operations_business_key_key" ON "financial_operations"("business_key");

-- CreateIndex
CREATE INDEX "financial_operations_partner_company_id_created_at_id_idx" ON "financial_operations"("partner_company_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "financial_operations_source_type_source_id_idx" ON "financial_operations"("source_type", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "financial_operations_partner_company_id_action_request_id_key" ON "financial_operations"("partner_company_id", "action", "request_id");

-- CreateIndex
CREATE INDEX "financial_postings_operation_id_idx" ON "financial_postings"("operation_id");

-- CreateIndex
CREATE INDEX "financial_postings_account_currency_code_operation_id_idx" ON "financial_postings"("account", "currency_code", "operation_id");

-- CreateIndex
CREATE INDEX "financial_postings_booking_id_account_idx" ON "financial_postings"("booking_id", "account");

-- CreateIndex
CREATE INDEX "wallet_reservations_partner_company_id_status_idx" ON "wallet_reservations"("partner_company_id", "status");

-- CreateIndex
CREATE INDEX "wallet_reservations_source_type_source_id_status_idx" ON "wallet_reservations"("source_type", "source_id", "status");

-- CreateIndex
CREATE INDEX "wallet_reservation_events_reservation_id_created_at_id_idx" ON "wallet_reservation_events"("reservation_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "wallet_payment_methods_status_sort_order_id_idx" ON "wallet_payment_methods"("status", "sort_order", "id");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_payment_method_revisions_method_id_version_key" ON "wallet_payment_method_revisions"("method_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_top_up_requests_receipt_id_key" ON "wallet_top_up_requests"("receipt_id");

-- CreateIndex
CREATE INDEX "wallet_top_up_requests_status_created_at_id_idx" ON "wallet_top_up_requests"("status", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "wallet_top_up_requests_partner_company_id_created_at_id_idx" ON "wallet_top_up_requests"("partner_company_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "wallet_top_up_requests_reference_key_idx" ON "wallet_top_up_requests"("reference_key");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_top_up_requests_partner_company_id_request_id_key" ON "wallet_top_up_requests"("partner_company_id", "request_id");

-- CreateIndex
CREATE INDEX "wallet_receipt_fingerprints_fingerprint_idx" ON "wallet_receipt_fingerprints"("fingerprint");

-- CreateIndex
CREATE INDEX "wallet_events_source_type_source_id_created_at_id_idx" ON "wallet_events"("source_type", "source_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "wallet_events_partner_company_id_created_at_id_idx" ON "wallet_events"("partner_company_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "wallet_quotes_partner_company_id_action_expires_at_idx" ON "wallet_quotes"("partner_company_id", "action", "expires_at");

-- CreateIndex
CREATE INDEX "wallet_destinations_partner_company_id_is_active_created_at_idx" ON "wallet_destinations"("partner_company_id", "is_active", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_destination_revisions_destination_id_version_key" ON "wallet_destination_revisions"("destination_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_payout_route_revisions_route_id_version_key" ON "wallet_payout_route_revisions"("route_id", "version");

-- CreateIndex
CREATE INDEX "wallet_payout_requests_status_created_at_id_idx" ON "wallet_payout_requests"("status", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "wallet_payout_requests_partner_company_id_created_at_id_idx" ON "wallet_payout_requests"("partner_company_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "wallet_payout_requests_partner_company_id_request_id_key" ON "wallet_payout_requests"("partner_company_id", "request_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_payment_attempts_payout_request_id_key" ON "wallet_payment_attempts"("payout_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_payment_attempts_external_reference_key" ON "wallet_payment_attempts"("external_reference");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_payment_attempts_receipt_id_key" ON "wallet_payment_attempts"("receipt_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_payment_attempts_operation_id_key" ON "wallet_payment_attempts"("operation_id");

-- CreateIndex
CREATE INDEX "finance_allocations_partner_company_id_currency_code_state_idx" ON "finance_allocations"("partner_company_id", "currency_code", "state");

-- CreateIndex
CREATE INDEX "finance_allocations_source_ledger_entry_id_state_idx" ON "finance_allocations"("source_ledger_entry_id", "state");

-- CreateIndex
CREATE INDEX "finance_allocations_target_ledger_entry_id_idx" ON "finance_allocations"("target_ledger_entry_id");

-- CreateIndex
CREATE INDEX "finance_allocations_source_type_source_id_idx" ON "finance_allocations"("source_type", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_recovery_cases_source_key_key" ON "wallet_recovery_cases"("source_key");

-- CreateIndex
CREATE INDEX "wallet_recovery_cases_partner_company_id_status_idx" ON "wallet_recovery_cases"("partner_company_id", "status");

-- CreateIndex
CREATE INDEX "booking_wallet_funding_partner_company_id_idx" ON "booking_wallet_funding"("partner_company_id");

-- AddForeignKey
ALTER TABLE "partner_wallets" ADD CONSTRAINT "partner_wallets_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_wallet_policy_versions" ADD CONSTRAINT "partner_wallet_policy_versions_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_wallets"("partner_company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_operations" ADD CONSTRAINT "financial_operations_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_wallets"("partner_company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_operations" ADD CONSTRAINT "financial_operations_reversal_of_id_fkey" FOREIGN KEY ("reversal_of_id") REFERENCES "financial_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_postings" ADD CONSTRAINT "financial_postings_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "financial_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_postings" ADD CONSTRAINT "financial_postings_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_reservations" ADD CONSTRAINT "wallet_reservations_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_wallets"("partner_company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_reservation_events" ADD CONSTRAINT "wallet_reservation_events_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "wallet_reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_payment_method_revisions" ADD CONSTRAINT "wallet_payment_method_revisions_method_id_fkey" FOREIGN KEY ("method_id") REFERENCES "wallet_payment_methods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_top_up_requests" ADD CONSTRAINT "wallet_top_up_requests_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_wallets"("partner_company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_top_up_requests" ADD CONSTRAINT "wallet_top_up_requests_method_revision_id_fkey" FOREIGN KEY ("method_revision_id") REFERENCES "wallet_payment_method_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_top_up_requests" ADD CONSTRAINT "wallet_top_up_requests_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "finance_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_receipt_fingerprints" ADD CONSTRAINT "wallet_receipt_fingerprints_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "finance_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_events" ADD CONSTRAINT "wallet_events_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_wallets"("partner_company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_quotes" ADD CONSTRAINT "wallet_quotes_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_wallets"("partner_company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_destinations" ADD CONSTRAINT "wallet_destinations_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_wallets"("partner_company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_destination_revisions" ADD CONSTRAINT "wallet_destination_revisions_destination_id_fkey" FOREIGN KEY ("destination_id") REFERENCES "wallet_destinations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_payout_route_revisions" ADD CONSTRAINT "wallet_payout_route_revisions_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "wallet_payout_routes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_payout_requests" ADD CONSTRAINT "wallet_payout_requests_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_wallets"("partner_company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_payout_requests" ADD CONSTRAINT "wallet_payout_requests_destination_revision_id_fkey" FOREIGN KEY ("destination_revision_id") REFERENCES "wallet_destination_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_payment_attempts" ADD CONSTRAINT "wallet_payment_attempts_payout_request_id_fkey" FOREIGN KEY ("payout_request_id") REFERENCES "wallet_payout_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_payment_attempts" ADD CONSTRAINT "wallet_payment_attempts_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "finance_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_allocations" ADD CONSTRAINT "finance_allocations_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_wallets"("partner_company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_allocations" ADD CONSTRAINT "finance_allocations_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "financial_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_allocations" ADD CONSTRAINT "finance_allocations_source_ledger_entry_id_fkey" FOREIGN KEY ("source_ledger_entry_id") REFERENCES "ledger_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_allocations" ADD CONSTRAINT "finance_allocations_target_ledger_entry_id_fkey" FOREIGN KEY ("target_ledger_entry_id") REFERENCES "ledger_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_recovery_cases" ADD CONSTRAINT "wallet_recovery_cases_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_wallets"("partner_company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_recovery_cases" ADD CONSTRAINT "wallet_recovery_cases_debt_ledger_entry_id_fkey" FOREIGN KEY ("debt_ledger_entry_id") REFERENCES "ledger_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_wallet_funding" ADD CONSTRAINT "booking_wallet_funding_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_wallets"("partner_company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_wallet_funding" ADD CONSTRAINT "booking_wallet_funding_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Existing financial rows keep their values and meanings. Only additional types
-- and receipt purposes are accepted; no balances or historical rows are seeded.
ALTER TABLE wallet_recovery_cases ADD COLUMN debt_currency_code char(3) NOT NULL DEFAULT 'USD',
  ADD COLUMN debt_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN settled_debt_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN debt_units_per_usd numeric(18,8) NOT NULL DEFAULT 1;
ALTER TABLE wallet_recovery_cases ADD CHECK (debt_amount>=0 AND settled_debt_amount>=0 AND settled_debt_amount<=debt_amount AND debt_units_per_usd>0);
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_sign_by_type;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_sign_by_type CHECK (
  (type::text IN ('BOOKING_B2B_CHARGE','PARTNER_PAYOUT','CANCELLATION_CHARGE','NO_SHOW_CHARGE',
    'FINANCE_TO_WALLET','FINANCE_WITHDRAWAL','PAYOUT_FEE','WALLET_RECOVERY_DEBT') AND signed_amount > 0) OR
  (type::text IN ('FP_COLLECTION_APPLIED_TO_B2B','FP_COLLECTION_APPLIED_TO_EXCEPTION','PARTNER_CREDIT','PARTNER_PAYMENT',
    'WALLET_SETTLEMENT','WALLET_RECOVERY_PAYMENT','FINANCE_RETURN_CREDIT') AND signed_amount < 0) OR
  type::text IN ('REVERSAL','COLLECTION_RECONCILIATION','MANUAL_ADJUSTMENT','WALLET_SETTLEMENT_CORRECTION')
);
ALTER TABLE finance_receipts DROP CONSTRAINT finance_receipts_purpose_check;
ALTER TABLE finance_receipts ADD CONSTRAINT finance_receipts_purpose_check CHECK (
  (purpose='COLLECTION' AND booking_id IS NOT NULL AND collector IN ('PARTNER','FOURTH_PIRAMIDA')) OR
  (purpose IN ('TRANSFER','WALLET_TOP_UP','WALLET_PAYOUT') AND collector IS NULL)
);
ALTER TABLE partner_wallets ADD CHECK (status IN ('ACTIVE','SUSPENDED') AND version >= 0);
ALTER TABLE wallet_policy_versions ADD CHECK (mode IN ('OPTIONAL','REQUIRED'));
ALTER TABLE partner_wallet_policy_versions ADD CHECK (mode IN ('INHERIT','OPTIONAL','REQUIRED'));
ALTER TABLE financial_postings ADD CHECK (signed_amount <> 0 AND currency_code::text ~ '^[A-Z]{3}$'
  AND account IN ('WALLET','BOOKING_FUNDING','FINANCE_CLEARING','OFFLINE_CLEARING','FEE_CLEARING','RECOVERY','FX_CLEARING')
  AND (account <> 'WALLET' OR currency_code='USD')
  AND (account <> 'BOOKING_FUNDING' OR booking_id IS NOT NULL));
ALTER TABLE wallet_reservations ADD CHECK (amount > 0 AND version >= 0 AND status IN ('ACTIVE','CAPTURED','RELEASED')
  AND source_type IN ('BOOKING','AMENDMENT','PAYOUT'));
CREATE UNIQUE INDEX wallet_reservations_one_active_source ON wallet_reservations(source_type,source_id) WHERE status='ACTIVE';
ALTER TABLE wallet_payment_methods ADD CHECK (status IN ('DRAFT','PUBLISHED','DISABLED')
  AND kind IN ('BANK_TRANSFER','INSTAPAY','MOBILE_WALLET','OTHER') AND jsonb_typeof(draft)='object');
ALTER TABLE wallet_payment_method_revisions ADD CHECK (cardinality(currencies)>0 AND jsonb_typeof(details)='object');
ALTER TABLE wallet_top_up_requests ADD CHECK (amount>0 AND version>=0 AND status IN ('PENDING_REVIEW','APPROVED','REJECTED','WITHDRAWN')
  AND (status <> 'APPROVED' OR (credited_usd>0 AND decision_operation_id IS NOT NULL AND review IS NOT NULL)));
ALTER TABLE wallet_destination_revisions ADD CHECK (status IN ('PENDING','VERIFIED','REVOKED') AND cardinality(currencies)>0
  AND (status <> 'VERIFIED' OR (verified_by_id IS NOT NULL AND verification_note IS NOT NULL AND verified_at IS NOT NULL)));
ALTER TABLE wallet_payout_route_revisions ADD CHECK (fixed_fee>=0 AND percent_fee>=0 AND percent_fee<100
  AND (fixed_fee>0 OR percent_fee>0 OR zero_fees_confirmed));
ALTER TABLE wallet_payout_requests ADD CHECK (funding_source IN ('WALLET','FINANCE') AND source_amount>0
  AND payout_amount>0 AND fee_amount>=0 AND fee_amount<source_amount AND version>=0
  AND (funding_source<>'WALLET' OR source_currency='USD')
  AND status IN ('PENDING_REVIEW','APPROVED','AWAITING_PARTNER_CONFIRMATION','PROCESSING','PAID','REJECTED','CANCELLED','FAILED','RECONCILIATION_REQUIRED'));
ALTER TABLE wallet_payment_attempts ADD CHECK (status IN ('PROCESSING','PAID','FAILED','UNKNOWN')
  AND (status<>'PAID' OR (paid_amount>0 AND paid_currency IS NOT NULL AND receipt_id IS NOT NULL
    AND external_reference IS NOT NULL AND occurred_at IS NOT NULL AND operation_id IS NOT NULL)));
ALTER TABLE finance_allocations ADD CHECK (amount>0 AND state IN ('RESERVED','CONSUMED','RELEASED','VERIFIED')
  AND source_type IN ('TRANSFER','PAYOUT','OFFSET','VERIFY','RECOVERY'));
ALTER TABLE wallet_recovery_cases ADD CHECK (recovered_usd>=0 AND outstanding_usd>=0 AND status IN ('OPEN','RESOLVED'));
ALTER TABLE booking_wallet_funding ADD CHECK (source IN ('ACCOUNT','WALLET') AND captured_usd>=0 AND refunded_usd>=0
  AND applied_usd>=0 AND applied_settlement_amount>=0 AND captured_usd>=refunded_usd+applied_usd);
ALTER TABLE wallet_top_up_requests ADD CONSTRAINT wallet_topup_operation_fk FOREIGN KEY(decision_operation_id) REFERENCES financial_operations(id);
ALTER TABLE wallet_payment_attempts ADD CONSTRAINT wallet_attempt_operation_fk FOREIGN KEY(operation_id) REFERENCES financial_operations(id);

CREATE FUNCTION wallet_history_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Posted wallet history is immutable; use a linked compensating operation.'; END;
$$;
DO $$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['financial_operations','financial_postings','wallet_events','wallet_reservation_events',
    'wallet_policy_versions','partner_wallet_policy_versions','wallet_payment_method_revisions','wallet_payout_route_revisions',
    'wallet_quotes','wallet_receipt_fingerprints'] LOOP
    EXECUTE format('CREATE TRIGGER wallet_history_mutation_guard BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION wallet_history_immutable()',name);
    EXECUTE format('CREATE TRIGGER wallet_history_truncate_guard BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION wallet_history_immutable()',name);
  END LOOP;
END $$;

CREATE FUNCTION wallet_state_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior text; next_state text;
BEGIN
  IF TG_OP='TRUNCATE' OR TG_OP='DELETE' THEN RAISE EXCEPTION 'Wallet requests and reservations must retain history.'; END IF;
  IF NEW.version <> OLD.version+1 THEN RAISE EXCEPTION 'Wallet changes require a new version.'; END IF;
  IF TG_TABLE_NAME='partner_wallets' THEN
    IF NEW.partner_company_id<>OLD.partner_company_id THEN RAISE EXCEPTION 'Wallet ownership is immutable.'; END IF;
  ELSIF TG_TABLE_NAME='wallet_destinations' THEN
    IF NEW.partner_company_id<>OLD.partner_company_id OR (OLD.safety_revoked AND NOT NEW.safety_revoked) THEN RAISE EXCEPTION 'Destination ownership and safety revocation are permanent.'; END IF;
  ELSIF TG_TABLE_NAME='wallet_reservations' THEN
    IF OLD.status<>'ACTIVE' OR NEW.partner_company_id<>OLD.partner_company_id OR NEW.source_type<>OLD.source_type OR NEW.source_id<>OLD.source_id THEN
      RAISE EXCEPTION 'A finalized wallet reservation cannot change.';
    END IF;
  ELSIF TG_TABLE_NAME='wallet_top_up_requests' THEN
    IF OLD.status<>'PENDING_REVIEW' OR
      (to_jsonb(NEW)-ARRAY['status','version','credited_usd','decision_operation_id','review']) IS DISTINCT FROM
      (to_jsonb(OLD)-ARRAY['status','version','credited_usd','decision_operation_id','review']) THEN
      RAISE EXCEPTION 'Submitted top-up claims are immutable.';
    END IF;
  ELSIF TG_TABLE_NAME='wallet_payout_requests' THEN
    prior:=OLD.status; next_state:=NEW.status;
    IF OLD.partner_company_id<>NEW.partner_company_id OR OLD.funding_source<>NEW.funding_source OR OLD.source_currency<>NEW.source_currency
      OR OLD.request_id<>NEW.request_id OR OLD.request_hash<>NEW.request_hash OR OLD.submitted_by_id<>NEW.submitted_by_id THEN
      RAISE EXCEPTION 'A payout cannot change ownership or funding source.';
    END IF;
    IF NOT ((prior='PENDING_REVIEW' AND next_state IN ('APPROVED','REJECTED','CANCELLED','AWAITING_PARTNER_CONFIRMATION')) OR
      (prior='APPROVED' AND next_state IN ('PROCESSING','CANCELLED','AWAITING_PARTNER_CONFIRMATION')) OR
      (prior='AWAITING_PARTNER_CONFIRMATION' AND next_state IN ('PENDING_REVIEW','CANCELLED','REJECTED')) OR
      (prior='PROCESSING' AND next_state IN ('PAID','FAILED','RECONCILIATION_REQUIRED')) OR
      (prior='RECONCILIATION_REQUIRED' AND next_state IN ('PAID','FAILED'))) THEN
      RAISE EXCEPTION 'Illegal payout state transition.';
    END IF;
    IF (NEW.source_amount,NEW.payout_amount,NEW.fee_amount,NEW.destination_revision_id,NEW.terms,NEW.payout_currency) IS DISTINCT FROM
      (OLD.source_amount,OLD.payout_amount,OLD.fee_amount,OLD.destination_revision_id,OLD.terms,OLD.payout_currency)
      AND NOT (prior='AWAITING_PARTNER_CONFIRMATION' AND next_state='PENDING_REVIEW') THEN
      RAISE EXCEPTION 'Revised payout terms require Partner consent.';
    END IF;
  ELSIF TG_TABLE_NAME='wallet_payment_attempts' THEN
    IF OLD.status IN ('PAID','FAILED') OR OLD.payout_request_id<>NEW.payout_request_id THEN RAISE EXCEPTION 'A finalized payout attempt cannot change.'; END IF;
  ELSIF TG_TABLE_NAME='finance_allocations' THEN
    IF OLD.state<>'RESERVED' OR NEW.state NOT IN ('CONSUMED','RELEASED') OR
      (to_jsonb(NEW)-ARRAY['state','operation_id']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','operation_id']) THEN
      RAISE EXCEPTION 'Finance allocations are immutable after consumption or release.';
    END IF;
  ELSIF TG_TABLE_NAME='booking_wallet_funding' THEN
    IF NEW.partner_company_id<>OLD.partner_company_id OR NEW.policy IS DISTINCT FROM OLD.policy OR
      (NEW.source<>OLD.source AND OLD.captured_usd<>0) THEN RAISE EXCEPTION 'Booking funding policy and captured source are frozen.'; END IF;
  END IF;
  RETURN NEW;
END $$;
DO $$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['wallet_reservations','wallet_top_up_requests','wallet_payout_requests','wallet_payment_attempts',
    'booking_wallet_funding','wallet_recovery_cases','partner_wallets','wallet_destinations','wallet_payment_methods','wallet_payout_routes'] LOOP
    EXECUTE format('CREATE TRIGGER wallet_state_guard BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION wallet_state_guard()',name);
    EXECUTE format('CREATE TRIGGER wallet_state_truncate_guard BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION wallet_state_guard()',name);
  END LOOP;
END $$;
-- Allocations have no mutable version column: only a guarded hold transition is legal.
CREATE FUNCTION wallet_allocation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP<>'UPDATE' OR OLD.state<>'RESERVED' OR NEW.state NOT IN ('CONSUMED','RELEASED') OR
    (to_jsonb(NEW)-ARRAY['state','operation_id']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','operation_id']) THEN
    RAISE EXCEPTION 'Finance source allocations are immutable except for hold finalization.';
  END IF; RETURN NEW;
END $$;
CREATE TRIGGER wallet_allocation_guard BEFORE UPDATE OR DELETE ON finance_allocations FOR EACH ROW EXECUTE FUNCTION wallet_allocation_guard();
CREATE TRIGGER wallet_allocation_truncate_guard BEFORE TRUNCATE ON finance_allocations FOR EACH STATEMENT EXECUTE FUNCTION wallet_history_immutable();
CREATE FUNCTION wallet_destination_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP<>'UPDATE' OR OLD.status='REVOKED' OR
    (to_jsonb(NEW)-ARRAY['status','verified_by_id','verification_note','verified_at']) IS DISTINCT FROM
    (to_jsonb(OLD)-ARRAY['status','verified_by_id','verification_note','verified_at']) THEN
    RAISE EXCEPTION 'Bank destination snapshots are immutable; submit a new revision.';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER wallet_destination_revision_guard BEFORE UPDATE OR DELETE ON wallet_destination_revisions FOR EACH ROW EXECUTE FUNCTION wallet_destination_revision_guard();
CREATE TRIGGER wallet_destination_revision_truncate_guard BEFORE TRUNCATE ON wallet_destination_revisions FOR EACH STATEMENT EXECUTE FUNCTION wallet_history_immutable();

CREATE FUNCTION wallet_financial_constraint() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid uuid; opid uuid; cash numeric; holds numeric; n integer; bad integer; source_row record; allocated numeric;
BEGIN
  IF TG_TABLE_NAME='financial_postings' THEN
    opid:=NEW.operation_id;
    EXECUTE format('SELECT partner_company_id FROM %I.financial_operations WHERE id=$1',TG_TABLE_SCHEMA) INTO pid USING opid;
  ELSIF TG_TABLE_NAME='financial_operations' THEN opid:=NEW.id; pid:=NEW.partner_company_id;
  ELSIF TG_TABLE_NAME='wallet_payment_attempts' THEN
    EXECUTE format('SELECT partner_company_id FROM %I.wallet_payout_requests WHERE id=$1',TG_TABLE_SCHEMA) INTO pid USING NEW.payout_request_id;
  ELSE pid:=NEW.partner_company_id; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(TG_TABLE_SCHEMA||':partner-finance'),hashtext(pid::text));
  IF opid IS NOT NULL THEN
    EXECUTE format('SELECT count(*) FROM %I.financial_postings WHERE operation_id=$1',TG_TABLE_SCHEMA) INTO n USING opid;
    EXECUTE format('SELECT count(*) FROM (SELECT currency_code FROM %I.financial_postings WHERE operation_id=$1 GROUP BY currency_code HAVING sum(signed_amount)<>0) x',TG_TABLE_SCHEMA) INTO bad USING opid;
    IF n<2 OR bad<>0 THEN RAISE EXCEPTION 'Financial operations must balance independently in every currency.'; END IF;
    EXECUTE format('SELECT count(*) FROM %I.financial_postings p JOIN %I.bookings b ON b.id=p.booking_id WHERE p.operation_id=$1 AND b.partner_company_id<>$2',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO bad USING opid,pid;
    IF bad<>0 THEN RAISE EXCEPTION 'A wallet posting cannot reference another Partner booking.'; END IF;
  END IF;
  EXECUTE format('SELECT coalesce(sum(p.signed_amount),0) FROM %I.financial_postings p JOIN %I.financial_operations o ON o.id=p.operation_id WHERE o.partner_company_id=$1 AND p.account=''WALLET''',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO cash USING pid;
  EXECUTE format('SELECT coalesce(sum(amount),0) FROM %I.wallet_reservations WHERE partner_company_id=$1 AND status=''ACTIVE''',TG_TABLE_SCHEMA) INTO holds USING pid;
  IF cash<0 OR cash<holds THEN RAISE EXCEPTION 'Wallet funds cannot be negative or over-reserved.'; END IF;
  EXECUTE format('SELECT count(*) FROM %I.booking_wallet_funding f WHERE f.partner_company_id=$1 AND f.captured_usd-f.refunded_usd-f.applied_usd<>(SELECT coalesce(sum(p.signed_amount),0) FROM %I.financial_postings p WHERE p.booking_id=f.booking_id AND p.account=''BOOKING_FUNDING'')',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO bad USING pid;
  IF bad<>0 THEN RAISE EXCEPTION 'Booking funding projections must match the immutable journal.'; END IF;
  EXECUTE format('SELECT count(*) FROM %I.wallet_payout_requests r WHERE r.partner_company_id=$1 AND r.status IN (''PENDING_REVIEW'',''APPROVED'',''AWAITING_PARTNER_CONFIRMATION'',''PROCESSING'',''RECONCILIATION_REQUIRED'') AND ((r.funding_source=''WALLET'' AND r.source_amount<>(SELECT coalesce(sum(h.amount),0) FROM %I.wallet_reservations h WHERE h.source_id=r.id AND h.source_type=''PAYOUT'' AND h.status=''ACTIVE'')) OR (r.funding_source=''FINANCE'' AND r.source_amount<>(SELECT coalesce(sum(a.amount),0) FROM %I.finance_allocations a WHERE a.source_id=r.id AND a.source_type=''PAYOUT'' AND a.state=''RESERVED'')))',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO bad USING pid;
  IF bad<>0 THEN RAISE EXCEPTION 'An unpaid withdrawal must retain its full funding reservation.'; END IF;
  EXECUTE format('SELECT count(*) FROM %I.wallet_payout_requests r LEFT JOIN %I.wallet_payment_attempts a ON a.payout_request_id=r.id LEFT JOIN %I.finance_receipts p ON p.id=a.receipt_id WHERE r.partner_company_id=$1 AND r.status=''PAID'' AND (a.status IS DISTINCT FROM ''PAID'' OR p.claimed_at IS NULL OR p.partner_company_id<>r.partner_company_id OR p.purpose<>''WALLET_PAYOUT'')',TG_TABLE_SCHEMA,TG_TABLE_SCHEMA,TG_TABLE_SCHEMA) INTO bad USING pid;
  IF bad<>0 THEN RAISE EXCEPTION 'Paid withdrawals require a finalized attempt and owned, claimed bank evidence.'; END IF;
  IF TG_TABLE_NAME='finance_allocations' THEN
   IF NEW.state IN ('RESERVED','CONSUMED','VERIFIED') THEN
    EXECUTE format('SELECT * FROM %I.ledger_entries WHERE id=$1 FOR UPDATE',TG_TABLE_SCHEMA) INTO source_row USING NEW.source_ledger_entry_id;
    IF source_row.partner_company_id<>pid OR source_row.currency_code<>NEW.currency_code OR source_row.signed_amount>=0 THEN
      RAISE EXCEPTION 'Finance credit allocation scope or currency is invalid.';
    END IF;
    EXECUTE format('SELECT coalesce(sum(amount),0) FROM %I.finance_allocations WHERE source_ledger_entry_id=$1 AND state IN (''RESERVED'',''CONSUMED'')',TG_TABLE_SCHEMA) INTO allocated USING NEW.source_ledger_entry_id;
    IF allocated> -source_row.signed_amount THEN RAISE EXCEPTION 'A Finance credit source cannot be spent twice.'; END IF;
    IF NEW.target_ledger_entry_id IS NOT NULL THEN
      EXECUTE format('SELECT * FROM %I.ledger_entries WHERE id=$1 FOR UPDATE',TG_TABLE_SCHEMA) INTO source_row USING NEW.target_ledger_entry_id;
      IF source_row.partner_company_id<>pid OR source_row.currency_code<>NEW.currency_code OR source_row.signed_amount<=0 THEN
        RAISE EXCEPTION 'Finance offset debt scope or currency is invalid.';
      END IF;
      EXECUTE format('SELECT coalesce(sum(amount),0) FROM %I.finance_allocations WHERE target_ledger_entry_id=$1 AND state=''CONSUMED''',TG_TABLE_SCHEMA) INTO allocated USING NEW.target_ledger_entry_id;
      IF allocated>source_row.signed_amount THEN RAISE EXCEPTION 'A Finance debt cannot be offset twice.'; END IF;
    END IF;
  END IF;
   END IF;
  IF TG_TABLE_NAME='wallet_top_up_requests' THEN
    EXECUTE format('SELECT count(*) FROM %I.finance_receipts WHERE id=$1 AND partner_company_id=$2 AND purpose=''WALLET_TOP_UP'' AND claimed_at IS NOT NULL AND expired_at IS NULL',TG_TABLE_SCHEMA) INTO n USING NEW.receipt_id,pid;
    IF n<>1 THEN RAISE EXCEPTION 'Top-up evidence must be owned and claimed atomically.'; END IF;
  END IF;
  RETURN NULL;
END $$;
DO $$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['financial_operations','financial_postings','wallet_reservations','finance_allocations','wallet_top_up_requests','wallet_payout_requests','wallet_payment_attempts','booking_wallet_funding'] LOOP
    EXECUTE format('CREATE CONSTRAINT TRIGGER wallet_financial_constraint AFTER INSERT OR UPDATE ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION wallet_financial_constraint()',name);
  END LOOP;
END $$;
