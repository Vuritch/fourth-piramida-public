CREATE TABLE "administrative_audit_events" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(), "actor_id" UUID, "request_id" UUID, "partner_company_id" UUID,
  "category" VARCHAR(40) NOT NULL, "entity_type" VARCHAR(60) NOT NULL, "entity_id" UUID NOT NULL,
  "action" VARCHAR(100) NOT NULL, "detail" VARCHAR(2000), "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "administrative_audit_events_created_at_id_idx" ON "administrative_audit_events"("created_at" DESC, "id" DESC);
CREATE INDEX "administrative_audit_events_partner_company_id_created_at_idx" ON "administrative_audit_events"("partner_company_id", "created_at" DESC);
CREATE INDEX "administrative_audit_events_entity_type_entity_id_created_at_idx" ON "administrative_audit_events"("entity_type", "entity_id", "created_at" DESC);
CREATE FUNCTION "protect_administrative_audit_events"() RETURNS TRIGGER AS $$
BEGIN RAISE EXCEPTION 'Administrative audit events are immutable.'; END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "administrative_audit_events_immutable_guard" BEFORE UPDATE OR DELETE ON "administrative_audit_events"
  FOR EACH ROW EXECUTE FUNCTION "protect_administrative_audit_events"();
CREATE TRIGGER "administrative_audit_events_truncate_guard" BEFORE TRUNCATE ON "administrative_audit_events"
  FOR EACH STATEMENT EXECUTE FUNCTION "protect_administrative_audit_events"();
