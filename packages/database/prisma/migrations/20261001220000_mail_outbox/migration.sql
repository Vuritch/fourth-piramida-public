CREATE TABLE "outbound_mail" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(), "envelope" TEXT, "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0, "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "lease_until" TIMESTAMPTZ(3), "expires_at" TIMESTAMPTZ(3) NOT NULL, "sent_at" TIMESTAMPTZ(3),
  "last_error" VARCHAR(80), "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CHECK ("status" IN ('PENDING', 'SENDING', 'SENT', 'FAILED', 'EXPIRED')),
  CHECK ("attempts" >= 0)
);
CREATE INDEX "outbound_mail_status_next_attempt_at_idx" ON "outbound_mail"("status", "next_attempt_at");
CREATE INDEX "outbound_mail_created_at_id_idx" ON "outbound_mail"("created_at" DESC, "id" DESC);
