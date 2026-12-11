-- CreateEnum
CREATE TYPE "partner_company_status" AS ENUM (
    'DRAFT',
    'PENDING_REVIEW',
    'CHANGES_REQUESTED',
    'ACTIVE',
    'SUSPENDED',
    'REJECTED',
    'ARCHIVED'
);

-- CreateTable
CREATE TABLE "partner_companies" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "legal_name" VARCHAR(200) NOT NULL,
    "display_name" VARCHAR(200),
    "status" "partner_company_status" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archived_at" TIMESTAMPTZ(3),

    CONSTRAINT "partner_companies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "partner_companies_status_idx" ON "partner_companies"("status");
