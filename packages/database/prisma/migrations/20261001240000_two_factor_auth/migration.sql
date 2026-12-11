ALTER TABLE "user" ADD COLUMN "two_factor_enabled" BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE "two_factors" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(), "user_id" UUID NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "secret" TEXT NOT NULL, "backup_codes" TEXT NOT NULL, "verified" BOOLEAN NOT NULL DEFAULT TRUE,
  "failed_verification_count" INTEGER NOT NULL DEFAULT 0, "locked_until" TIMESTAMPTZ(3)
);
CREATE INDEX "two_factors_secret_idx" ON "two_factors"("secret");
CREATE INDEX "two_factors_user_id_idx" ON "two_factors"("user_id");
-- Existing privileged sessions must reauthenticate after the security upgrade.
DELETE FROM "session" WHERE "user_id" IN (SELECT "id" FROM "user" WHERE "role" = 'PLATFORM_ADMIN');
CREATE FUNCTION "audit_mfa_change"() RETURNS TRIGGER AS $$
BEGIN
  IF NEW."two_factor_enabled" IS DISTINCT FROM OLD."two_factor_enabled" THEN
    INSERT INTO "administrative_audit_events" ("actor_id", "category", "entity_type", "entity_id", "action")
      VALUES (NEW."id", 'SECURITY', 'USER', NEW."id", CASE WHEN NEW."two_factor_enabled" THEN 'MFA_ENABLED' ELSE 'MFA_DISABLED' END);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DO $$
DECLARE target_schema TEXT := current_schema();
BEGIN EXECUTE format('ALTER FUNCTION %I.audit_mfa_change() SET search_path = %I, pg_catalog', target_schema, target_schema); END;
$$;
CREATE TRIGGER "user_mfa_audit" AFTER UPDATE ON "user" FOR EACH ROW EXECUTE FUNCTION "audit_mfa_change"();
