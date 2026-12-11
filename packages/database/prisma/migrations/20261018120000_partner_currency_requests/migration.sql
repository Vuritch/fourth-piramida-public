-- CreateEnum
CREATE TYPE "partner_currency_change_request_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "partner_companies" ADD COLUMN "scheduled_settlement_currency" CHAR(3),
ADD COLUMN "scheduled_settlement_currency_effective_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "partner_currency_change_requests" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "partner_company_id" UUID NOT NULL,
    "current_currency" CHAR(3) NOT NULL,
    "requested_currency" CHAR(3) NOT NULL,
    "status" "partner_currency_change_request_status" NOT NULL DEFAULT 'PENDING',
    "effective_date" TIMESTAMPTZ(3),
    "applied_at" TIMESTAMPTZ(3),
    "partner_notes" VARCHAR(1000),
    "admin_notes" VARCHAR(1000),
    "requested_by_user_id" UUID NOT NULL,
    "reviewed_by_user_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_currency_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "partner_currency_change_requests_partner_company_id_status_idx" ON "partner_currency_change_requests"("partner_company_id", "status");

-- CreateIndex
CREATE INDEX "partner_currency_change_requests_status_created_at_idx" ON "partner_currency_change_requests"("status", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "partner_currency_change_requests" ADD CONSTRAINT "partner_currency_change_requests_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_currency_change_requests" ADD CONSTRAINT "partner_currency_change_requests_requested_by_user_id_fkey" FOREIGN KEY ("requested_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_currency_change_requests" ADD CONSTRAINT "partner_currency_change_requests_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
