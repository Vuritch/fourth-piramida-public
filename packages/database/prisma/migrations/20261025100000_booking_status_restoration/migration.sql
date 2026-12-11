ALTER TABLE bookings ADD COLUMN settlement_generation integer NOT NULL DEFAULT 0 CHECK (settlement_generation >= 0);
CREATE TABLE booking_status_corrections (
 id uuid PRIMARY KEY DEFAULT uuidv7(), request_id uuid NOT NULL UNIQUE, request_hash varchar(64) NOT NULL,
 booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT, actor_id uuid NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
 operation varchar(30) NOT NULL CHECK(operation IN ('RESTORE_GUESTS','CHANGE_STATUS')), target_status varchar(20) NOT NULL CHECK(target_status IN ('CONFIRMED','COMPLETED','CANCELLED')),
 reason varchar(1000) NOT NULL CHECK(length(trim(reason)) BETWEEN 10 AND 1000), before jsonb NOT NULL, after jsonb NOT NULL,
 created_at timestamptz(3) NOT NULL DEFAULT now());
CREATE INDEX ON booking_status_corrections(booking_id,created_at);
CREATE TABLE booking_restoration_requests (
 id uuid PRIMARY KEY DEFAULT uuidv7(), request_id uuid NOT NULL UNIQUE, request_hash varchar(64) NOT NULL,
 booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT, partner_company_id uuid NOT NULL REFERENCES partner_companies(id) ON DELETE RESTRICT,
 requested_by_id uuid NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT, status varchar(20) NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED','WITHDRAWN','EXPIRED','SUPERSEDED')),
 selection jsonb NOT NULL, reason varchar(1000) NOT NULL CHECK(length(trim(reason)) BETWEEN 10 AND 1000), expires_at timestamptz(3) NOT NULL,
 created_at timestamptz(3) NOT NULL DEFAULT now(), decided_at timestamptz(3), decided_by_id uuid REFERENCES "user"(id) ON DELETE RESTRICT,
 decision_reason varchar(1000), correction_id uuid REFERENCES booking_status_corrections(id) ON DELETE RESTRICT, version integer NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX booking_restoration_one_pending ON booking_restoration_requests(booking_id) WHERE status='PENDING';
CREATE INDEX ON booking_restoration_requests(status,expires_at);
CREATE INDEX ON booking_restoration_requests(booking_id,created_at);
CREATE TABLE booking_restoration_request_events (
 id uuid PRIMARY KEY DEFAULT uuidv7(), restoration_request_id uuid NOT NULL REFERENCES booking_restoration_requests(id) ON DELETE RESTRICT,
 booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT, actor_id uuid REFERENCES "user"(id) ON DELETE RESTRICT,
 status varchar(20) NOT NULL, reason varchar(1000) NOT NULL, created_at timestamptz(3) NOT NULL DEFAULT now());
CREATE INDEX ON booking_restoration_request_events(restoration_request_id,created_at);
CREATE TRIGGER booking_status_correction_immutable BEFORE UPDATE OR DELETE ON booking_status_corrections FOR EACH ROW EXECUTE FUNCTION booking_cancellation_revision_immutable();
CREATE TRIGGER booking_status_correction_truncate BEFORE TRUNCATE ON booking_status_corrections FOR EACH STATEMENT EXECUTE FUNCTION booking_cancellation_revision_immutable();
CREATE TRIGGER booking_restoration_event_immutable BEFORE UPDATE OR DELETE ON booking_restoration_request_events FOR EACH ROW EXECUTE FUNCTION booking_cancellation_revision_immutable();
CREATE TRIGGER booking_restoration_event_truncate BEFORE TRUNCATE ON booking_restoration_request_events FOR EACH STATEMENT EXECUTE FUNCTION booking_cancellation_revision_immutable();

CREATE FUNCTION protect_restoration_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Restoration request history is retained.'; END IF;
 IF OLD.status<>'PENDING' OR NEW.selection IS DISTINCT FROM OLD.selection OR NEW.reason<>OLD.reason OR NEW.booking_id<>OLD.booking_id OR NEW.partner_company_id<>OLD.partner_company_id OR NEW.requested_by_id<>OLD.requested_by_id OR NEW.expires_at<>OLD.expires_at OR NEW.created_at<>OLD.created_at OR NEW.request_id<>OLD.request_id OR NEW.request_hash<>OLD.request_hash OR NEW.status='PENDING' OR NEW.version<>OLD.version+1 THEN
  RAISE EXCEPTION 'Only a pending restoration request can receive one recorded decision.';
 END IF;
 RETURN NEW;
END; $$;


CREATE TRIGGER booking_restoration_request_guard BEFORE UPDATE OR DELETE ON booking_restoration_requests FOR EACH ROW EXECUTE FUNCTION protect_restoration_request();

-- Keep the existing revision authorization and add immutable status corrections.
CREATE OR REPLACE FUNCTION protect_decided_booking_exception_case() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE authorized boolean := false;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'A decided booking exception is immutable.'; END IF;
 IF OLD.status<>'PENDING' THEN
  SELECT EXISTS(SELECT 1 FROM booking_cancellation_revisions r JOIN "user" u ON u.id=r.actor_id JOIN bookings b ON b.id=r.booking_id AND b.version=(r.before->>'bookingVersion')::integer
   WHERE r.id=(NEW.decision_details->>'latestRevisionId')::uuid AND r.case_id=OLD.id AND r.actor_id=NEW.decided_by_id AND u.role='PLATFORM_ADMIN'
   AND r.before->'cancellation'->>'status'=OLD.status::text AND r.after->'cancellation'->>'status'=NEW.status::text
   AND (r.after->'cancellation'->>'finalAmount')::numeric=NEW.final_amount AND r.reason=NEW.decision_reason
   AND (r.before->'cancellation'->>'finalAmount')::numeric IS NOT DISTINCT FROM OLD.final_amount AND b.id=OLD.booking_id) INTO authorized;
  IF NOT authorized THEN
   SELECT EXISTS(SELECT 1 FROM booking_status_corrections c JOIN "user" u ON u.id=c.actor_id JOIN bookings b ON b.id=c.booking_id,
     jsonb_array_elements(c.before->'cases') x, jsonb_array_elements(c.after->'caseChanges') y
    WHERE c.id=(NEW.decision_details->>'statusCorrectionId')::uuid AND c.booking_id=OLD.booking_id AND c.actor_id=NEW.decided_by_id AND u.role='PLATFORM_ADMIN'
     AND b.version=(c.before->>'bookingVersion')::integer AND x->>'id'=OLD.id::text AND x->>'status'=OLD.status::text
     AND (x->>'finalAmount')::numeric IS NOT DISTINCT FROM OLD.final_amount AND y->>'id'=OLD.id::text
     AND y->>'status'=NEW.status::text AND (y->>'finalAmount')::numeric=NEW.final_amount AND c.reason=NEW.decision_reason) INTO authorized;
  END IF;
  IF NOT authorized THEN RAISE EXCEPTION 'A decided booking exception is immutable outside an audited correction.'; END IF;
 END IF;
 IF NEW.booking_id<>OLD.booking_id OR NEW.kind<>OLD.kind OR NEW.request_note<>OLD.request_note OR NEW.proposed_amount<>OLD.proposed_amount OR NEW.policy_snapshot IS DISTINCT FROM OLD.policy_snapshot OR NEW.requested_by_id IS DISTINCT FROM OLD.requested_by_id OR NEW.requested_at<>OLD.requested_at OR NEW.currency_code<>OLD.currency_code OR NEW.automatic<>OLD.automatic OR NEW.affected_adult_count<>OLD.affected_adult_count OR NEW.affected_child_count<>OLD.affected_child_count OR NEW.affected_infant_count<>OLD.affected_infant_count OR NEW.affected_entitlement_amount IS DISTINCT FROM OLD.affected_entitlement_amount THEN RAISE EXCEPTION 'The submitted exception request is immutable.'; END IF;
 RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION protect_booking_financial_posted_at() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE authorized boolean := false;
BEGIN
 IF OLD.financial_posted_at IS NOT NULL AND NEW.financial_posted_at IS DISTINCT FROM OLD.financial_posted_at THEN
  IF NEW.financial_posted_at IS NULL AND OLD.exception_status='CANCELLED' AND NEW.exception_status='NONE' THEN
   SELECT EXISTS(SELECT 1 FROM booking_cancellation_revisions r JOIN "user" u ON u.id=r.actor_id WHERE r.booking_id=OLD.id AND r.action='RESTORE' AND (r.before->>'bookingVersion')::integer=OLD.version AND r.actor_id=NEW.updated_by_user_id AND u.role='PLATFORM_ADMIN') INTO authorized;
  END IF;
  IF NOT authorized THEN
   SELECT EXISTS(SELECT 1 FROM booking_status_corrections c JOIN "user" u ON u.id=c.actor_id WHERE c.booking_id=OLD.id AND (c.before->>'bookingVersion')::integer=OLD.version AND c.actor_id=NEW.updated_by_user_id AND u.role='PLATFORM_ADMIN' AND NEW.settlement_generation=OLD.settlement_generation+1) INTO authorized;
  END IF;
  IF NOT authorized THEN RAISE EXCEPTION 'The financial posting projection requires an audited correction.'; END IF;
 END IF;
 RETURN NEW;
END; $$;

-- Functions must resolve tenant/test schema tables on pooled connections too.
DO $$ DECLARE s text := current_schema(); BEGIN
 EXECUTE format('ALTER FUNCTION %I.protect_decided_booking_exception_case() SET search_path TO %I, pg_catalog',s,s);
 EXECUTE format('ALTER FUNCTION %I.protect_booking_financial_posted_at() SET search_path TO %I, pg_catalog',s,s);
END $$;
