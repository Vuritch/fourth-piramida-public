-- Phase 05D1: Partner Admin invitation foundation.
--
-- Security properties:
--   * invite tokens are never stored in plaintext
--   * only SHA-256 token hashes are persisted
--   * email is normalized to lowercase
--   * one pending invitation per partner/email
--   * invitation lifecycle is constrained at the database layer

CREATE TYPE "partner_invitation_status" AS ENUM (
    'PENDING',
    'ACCEPTED',
    'REVOKED',
    'EXPIRED'
);

CREATE TABLE "partner_invitations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "partner_company_id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "status" "partner_invitation_status" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "accepted_by_user_id" UUID,
    "accepted_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_invitations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "partner_invitations_email_lowercase_check"
        CHECK ("email" = lower("email")),
    CONSTRAINT "partner_invitations_expiry_check"
        CHECK ("expires_at" > "created_at"),
    CONSTRAINT "partner_invitations_state_check"
        CHECK (
            (
                "status" = 'PENDING'
                AND "accepted_by_user_id" IS NULL
                AND "accepted_at" IS NULL
                AND "revoked_at" IS NULL
            )
            OR (
                "status" = 'ACCEPTED'
                AND "accepted_by_user_id" IS NOT NULL
                AND "accepted_at" IS NOT NULL
                AND "revoked_at" IS NULL
            )
            OR (
                "status" = 'REVOKED'
                AND "accepted_by_user_id" IS NULL
                AND "accepted_at" IS NULL
                AND "revoked_at" IS NOT NULL
            )
            OR (
                "status" = 'EXPIRED'
                AND "accepted_by_user_id" IS NULL
                AND "accepted_at" IS NULL
                AND "revoked_at" IS NULL
            )
        )
);

CREATE UNIQUE INDEX "partner_invitations_token_hash_key"
    ON "partner_invitations"("token_hash");

CREATE UNIQUE INDEX "partner_invitations_pending_partner_email_key"
    ON "partner_invitations"("partner_company_id", "email")
    WHERE "status" = 'PENDING';

CREATE INDEX "partner_invitations_partner_company_id_status_idx"
    ON "partner_invitations"("partner_company_id", "status");

CREATE INDEX "partner_invitations_email_status_idx"
    ON "partner_invitations"("email", "status");

CREATE INDEX "partner_invitations_expires_at_status_idx"
    ON "partner_invitations"("expires_at", "status");

ALTER TABLE "partner_invitations"
    ADD CONSTRAINT "partner_invitations_partner_company_id_fkey"
    FOREIGN KEY ("partner_company_id")
    REFERENCES "partner_companies"("id")
    ON DELETE RESTRICT
    ON UPDATE CASCADE;

ALTER TABLE "partner_invitations"
    ADD CONSTRAINT "partner_invitations_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id")
    REFERENCES "user"("id")
    ON DELETE RESTRICT
    ON UPDATE CASCADE;

ALTER TABLE "partner_invitations"
    ADD CONSTRAINT "partner_invitations_accepted_by_user_id_fkey"
    FOREIGN KEY ("accepted_by_user_id")
    REFERENCES "user"("id")
    ON DELETE RESTRICT
    ON UPDATE CASCADE;
