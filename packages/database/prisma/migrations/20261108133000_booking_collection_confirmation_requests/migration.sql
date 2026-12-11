CREATE TABLE "booking_collection_confirmation_requests" (
  "id" uuid NOT NULL DEFAULT uuidv7(),
  "booking_id" uuid NOT NULL,
  "partner_company_id" uuid NOT NULL,
  "request_id" uuid NOT NULL,
  "collector" "booking_customer_collector" NOT NULL DEFAULT 'FOURTH_PIRAMIDA',
  "kind" "booking_customer_collection_kind" NOT NULL DEFAULT 'PAYMENT',
  "amount" numeric(14,2) NOT NULL,
  "currency_code" char(3) NOT NULL,
  "method_code" varchar(50) NOT NULL,
  "occurred_at" timestamptz(3) NOT NULL,
  "reference" varchar(160),
  "note" varchar(1000),
  "receipt_id" uuid,
  "receipt_storage_key" varchar(200),
  "status" varchar(24) NOT NULL DEFAULT 'PENDING',
  "collection_id" uuid,
  "requested_by_user_id" uuid NOT NULL,
  "approved_by_user_id" uuid,
  "approved_at" timestamptz(3),
  "cancelled_at" timestamptz(3),
  "created_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "booking_collection_confirmation_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "booking_collection_confirmation_requests_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_collection_confirmation_requests_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_collection_confirmation_requests_method_code_fkey" FOREIGN KEY ("method_code") REFERENCES "payment_methods"("code") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_collection_confirmation_requests_requested_by_user_id_fkey" FOREIGN KEY ("requested_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_collection_confirmation_requests_approved_by_user_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_collection_confirmation_requests_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "booking_customer_collections"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "booking_collection_confirmation_requests_booking_request_key" ON "booking_collection_confirmation_requests"("booking_id", "request_id");
CREATE INDEX "booking_collection_confirmation_requests_booking_status_idx" ON "booking_collection_confirmation_requests"("booking_id", "status", "created_at" DESC);
CREATE INDEX "booking_collection_confirmation_requests_partner_status_idx" ON "booking_collection_confirmation_requests"("partner_company_id", "status", "created_at" DESC);
