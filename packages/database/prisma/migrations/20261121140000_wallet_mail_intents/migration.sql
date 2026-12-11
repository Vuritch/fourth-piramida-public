CREATE TABLE "wallet_mail_intents" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "recipient_id" UUID NOT NULL,
  "partner_company_id" UUID,
  "source_entity_type" VARCHAR(60) NOT NULL,
  "source_entity_id" UUID NOT NULL,
  "required_permission" VARCHAR(100) NOT NULL,
  "title" VARCHAR(200) NOT NULL,
  "body" TEXT NOT NULL,
  "deep_link" VARCHAR(500) NOT NULL,
  "badge" VARCHAR(100) NOT NULL,
  "cta_label" VARCHAR(100) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "processed_at" TIMESTAMPTZ(3),
  "last_error" VARCHAR(80),
  CONSTRAINT "wallet_mail_intents_recipient_source_key" UNIQUE ("recipient_id", "source_entity_type", "source_entity_id")
);
CREATE INDEX "wallet_mail_intents_ready_idx" ON "wallet_mail_intents" ("processed_at", "next_attempt_at", "id");
CREATE INDEX "wallet_mail_intents_expiry_idx" ON "wallet_mail_intents" ("expires_at");
