-- A session created before enrollment must not inherit MFA verification.
CREATE OR REPLACE FUNCTION "audit_mfa_change"() RETURNS TRIGGER AS $$
BEGIN
  IF NEW."two_factor_enabled" IS DISTINCT FROM OLD."two_factor_enabled" THEN
    DELETE FROM "session" WHERE "user_id" = NEW."id";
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
