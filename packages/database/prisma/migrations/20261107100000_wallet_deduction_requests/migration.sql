CREATE TABLE "wallet_deduction_requests" (
  "id" uuid NOT NULL DEFAULT uuidv7(),
  "partner_company_id" uuid NOT NULL,
  "request_id" uuid NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "currency_code" char(3) NOT NULL DEFAULT 'USD',
  "reference" varchar(160) NOT NULL,
  "reason" varchar(1000) NOT NULL,
  "status" varchar(35) NOT NULL DEFAULT 'AWAITING_PARTNER_CONFIRMATION',
  "decline_reason" varchar(1000),
  "partner_confirmed_at" timestamptz(3),
  "partner_confirmed_by_id" uuid,
  "decision_operation_id" uuid,
  "receipt_id" uuid,
  "submitted_by_id" uuid NOT NULL,
  "created_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "version" integer NOT NULL DEFAULT 0,
  CONSTRAINT "wallet_deduction_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "wallet_deduction_requests_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_wallets"("partner_company_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "wallet_deduction_operation_fk" FOREIGN KEY ("decision_operation_id") REFERENCES "financial_operations"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT "wallet_deduction_requests_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "finance_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "wallet_deduction_requests_partner_company_id_request_id_key" ON "wallet_deduction_requests"("partner_company_id", "request_id");
CREATE INDEX "wallet_deduction_requests_status_created_at_id_idx" ON "wallet_deduction_requests"("status", "created_at" DESC, "id" DESC);
CREATE INDEX "wallet_deduction_requests_partner_company_id_created_at_id_idx" ON "wallet_deduction_requests"("partner_company_id", "created_at" DESC, "id" DESC);
