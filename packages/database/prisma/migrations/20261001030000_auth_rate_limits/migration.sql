CREATE TABLE "auth_rate_limits" (
  "key" CHAR(64) PRIMARY KEY,
  "attempts" INTEGER NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "auth_rate_limits_attempts_check" CHECK ("attempts" > 0)
);

CREATE INDEX "auth_rate_limits_expires_at_idx" ON "auth_rate_limits" ("expires_at");
