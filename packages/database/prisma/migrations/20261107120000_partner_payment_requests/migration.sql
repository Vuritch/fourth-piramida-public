CREATE TABLE "partner_payment_requests" (
  "id" uuid NOT NULL DEFAULT uuidv7(),
  "partner_company_id" uuid NOT NULL,
  "request_id" uuid NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "currency_code" char(3) NOT NULL,
  "method_code" varchar(50) NOT NULL,
  "payment_date" timestamptz(3) NOT NULL,
  "reference" varchar(160) NOT NULL,
  "note" varchar(1000),
  "receipt_id" uuid,
  "status" varchar(35) NOT NULL DEFAULT 'PENDING_REVIEW',
  "decline_reason" varchar(1000),
  "decision_by_user_id" uuid,
  "decision_at" timestamptz(3),
  "transfer_id" uuid,
  "submitted_by_user_id" uuid NOT NULL,
  "created_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "version" integer NOT NULL DEFAULT 0,
  CONSTRAINT "partner_payment_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_payment_requests_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_payment_requests_method_code_fkey" FOREIGN KEY ("method_code") REFERENCES "payment_methods"("code") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_payment_requests_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "finance_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_payment_requests_submitted_by_user_id_fkey" FOREIGN KEY ("submitted_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_payment_requests_decision_by_user_id_fkey" FOREIGN KEY ("decision_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_payment_requests_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "partner_money_transfers"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "partner_payment_requests_partner_company_id_request_id_key" ON "partner_payment_requests"("partner_company_id", "request_id");
CREATE INDEX "partner_payment_requests_status_created_at_id_idx" ON "partner_payment_requests"("status", "created_at" DESC, "id" DESC);
CREATE INDEX "partner_payment_requests_partner_company_id_created_at_id_idx" ON "partner_payment_requests"("partner_company_id", "created_at" DESC, "id" DESC);
