CREATE TABLE "booking_amendments" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(), "booking_id" UUID NOT NULL REFERENCES "bookings"("id") ON DELETE RESTRICT,
  "booking_version" INTEGER NOT NULL, "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','APPLIED','REJECTED')),
  "proposed_fields" JSONB NOT NULL, "proposed_quote" JSONB, "requested_by_id" UUID NOT NULL, "requested_by_name" VARCHAR(200) NOT NULL,
  "request_reason" VARCHAR(1000) NOT NULL, "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "decided_by_id" UUID, "decision_reason" VARCHAR(1000), "decided_at" TIMESTAMPTZ(3)
);
CREATE INDEX "booking_amendments_booking_id_status_requested_at_idx" ON "booking_amendments"("booking_id","status","requested_at");
CREATE UNIQUE INDEX "booking_amendments_one_pending" ON "booking_amendments"("booking_id") WHERE status='PENDING';
CREATE TABLE "booking_commercial_revisions" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(), "booking_id" UUID NOT NULL REFERENCES "bookings"("id") ON DELETE RESTRICT, "booking_version" INTEGER NOT NULL,
  "base_usd_amount" DECIMAL(14,2) NOT NULL, "addon_usd_amount" DECIMAL(14,2) NOT NULL, "discount_usd_amount" DECIMAL(14,2) NOT NULL, "final_usd_amount" DECIMAL(14,2) NOT NULL,
  "adjustment_kind" VARCHAR(32), "adjustment_value" DECIMAL(14,2), "adjustment_usd_amount" DECIMAL(14,2) NOT NULL DEFAULT 0, "adjustment_reason" VARCHAR(1000),
  "settlement_currency_code" CHAR(3) NOT NULL, "settlement_amount" DECIMAL(14,2) NOT NULL,
  "fx_rate_version_id" UUID REFERENCES "commercial_fx_rates"("id") ON DELETE RESTRICT, "units_per_usd" DECIMAL(18,8) NOT NULL,
  "details" JSONB NOT NULL, "confirmed_by_user_id" UUID NOT NULL REFERENCES "user"("id") ON DELETE RESTRICT,
  "confirmed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX "booking_commercial_revisions_booking_id_booking_version_key" ON "booking_commercial_revisions"("booking_id","booking_version");
CREATE FUNCTION "protect_booking_commercial_revisions"() RETURNS TRIGGER AS $$
BEGIN RAISE EXCEPTION 'Booking commercial revisions are immutable.'; END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "booking_commercial_revision_guard" BEFORE UPDATE OR DELETE ON "booking_commercial_revisions"
  FOR EACH ROW EXECUTE FUNCTION "protect_booking_commercial_revisions"();
CREATE TRIGGER "booking_commercial_revision_truncate_guard" BEFORE TRUNCATE ON "booking_commercial_revisions"
  FOR EACH STATEMENT EXECUTE FUNCTION "protect_booking_commercial_revisions"();
CREATE FUNCTION "protect_booking_amendment_final"() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'PENDING' THEN RAISE EXCEPTION 'Final amendment decisions are immutable.'; END IF;
  IF NEW.proposed_fields IS DISTINCT FROM OLD.proposed_fields OR NEW.booking_id <> OLD.booking_id OR
    NEW.requested_by_id <> OLD.requested_by_id OR NEW.booking_version <> OLD.booking_version OR NEW.proposed_quote IS DISTINCT FROM OLD.proposed_quote OR
    NEW.requested_by_name <> OLD.requested_by_name OR NEW.request_reason <> OLD.request_reason OR NEW.requested_at <> OLD.requested_at THEN
    RAISE EXCEPTION 'The submitted amendment is immutable.';
  END IF;
  IF NEW.status NOT IN ('APPLIED','REJECTED') OR NEW.decided_by_id IS NULL OR NEW.decided_at IS NULL OR length(trim(NEW.decision_reason)) < 10 THEN
    RAISE EXCEPTION 'A final amendment decision needs an actor, time and clear reason.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "booking_amendment_final_guard" BEFORE UPDATE OR DELETE ON "booking_amendments"
  FOR EACH ROW EXECUTE FUNCTION "protect_booking_amendment_final"();
CREATE TRIGGER "booking_amendment_truncate_guard" BEFORE TRUNCATE ON "booking_amendments"
  FOR EACH STATEMENT EXECUTE FUNCTION "protect_booking_commercial_revisions"();
CREATE TRIGGER "partner_groups_localization_changed" AFTER INSERT OR UPDATE OR DELETE ON "partner_groups"
  FOR EACH STATEMENT EXECUTE FUNCTION "bump_localization_revision"();
