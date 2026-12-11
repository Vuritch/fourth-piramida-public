-- Phase 04B: Better Auth core schema + Fourth Piramida role foundation.
--
-- Roles intentionally use a constrained VARCHAR instead of a PostgreSQL/Prisma enum.
-- Better Auth additional fields are string-based and this avoids Prisma enum adapter
-- incompatibilities while retaining database-level role validation.

CREATE TABLE "user" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "name" VARCHAR(200) NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "role" VARCHAR(32),
    "partner_company_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_role_allowed_check"
        CHECK ("role" IS NULL OR "role" IN ('PLATFORM_ADMIN', 'PARTNER_ADMIN')),
    CONSTRAINT "user_role_partner_check"
        CHECK (
            "role" IS NULL
            OR ("role" = 'PLATFORM_ADMIN' AND "partner_company_id" IS NULL)
            OR ("role" = 'PARTNER_ADMIN' AND "partner_company_id" IS NOT NULL)
        )
);

CREATE UNIQUE INDEX "user_email_key" ON "user"("email");
CREATE INDEX "user_role_idx" ON "user"("role");
CREATE INDEX "user_partner_company_id_idx" ON "user"("partner_company_id");

ALTER TABLE "user"
    ADD CONSTRAINT "user_partner_company_id_fkey"
    FOREIGN KEY ("partner_company_id")
    REFERENCES "partner_companies"("id")
    ON DELETE SET NULL
    ON UPDATE CASCADE;

CREATE TABLE "session" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "token" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip_address" VARCHAR(64),
    "user_agent" TEXT,
    "user_id" UUID NOT NULL,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "session_token_key" ON "session"("token");
CREATE INDEX "session_user_id_idx" ON "session"("user_id");

ALTER TABLE "session"
    ADD CONSTRAINT "session_user_id_fkey"
    FOREIGN KEY ("user_id")
    REFERENCES "user"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;

CREATE TABLE "account" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "account_id" VARCHAR(255) NOT NULL,
    "provider_id" VARCHAR(100) NOT NULL,
    "user_id" UUID NOT NULL,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "access_token_expires_at" TIMESTAMPTZ(3),
    "refresh_token_expires_at" TIMESTAMPTZ(3),
    "scope" TEXT,
    "id_token" TEXT,
    "password" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "account_user_id_idx" ON "account"("user_id");
CREATE INDEX "account_provider_id_account_id_idx"
    ON "account"("provider_id", "account_id");

ALTER TABLE "account"
    ADD CONSTRAINT "account_user_id_fkey"
    FOREIGN KEY ("user_id")
    REFERENCES "user"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;

CREATE TABLE "verification" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "identifier" VARCHAR(320) NOT NULL,
    "value" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "verification_identifier_idx"
    ON "verification"("identifier");
