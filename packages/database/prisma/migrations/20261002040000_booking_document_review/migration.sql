ALTER TABLE "booking_documents"
  ADD COLUMN "review_status" VARCHAR(20) NOT NULL DEFAULT 'APPROVED',
  ADD COLUMN "reviewed_at" TIMESTAMPTZ(3),
  ADD COLUMN "reviewed_by_user_id" UUID,
  ADD COLUMN "review_reason" VARCHAR(1000),
  ADD COLUMN "removal_requested_at" TIMESTAMPTZ(3),
  ADD COLUMN "removal_requested_by_user_id" UUID,
  ADD CONSTRAINT "booking_documents_review_status_check" CHECK ("review_status" IN ('PENDING','APPROVED','REJECTED')),
  ADD CONSTRAINT "booking_documents_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "booking_documents_removal_requested_by_user_id_fkey" FOREIGN KEY ("removal_requested_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "booking_documents_review_status_created_at_idx" ON "booking_documents"("review_status", "created_at");
