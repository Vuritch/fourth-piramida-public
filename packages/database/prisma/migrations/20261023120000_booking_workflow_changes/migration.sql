BEGIN;
ALTER TYPE booking_exception_case_status ADD VALUE IF NOT EXISTS 'RESTORED';
ALTER TABLE bookings
  ADD COLUMN document_cancellation_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN document_closed_at timestamptz(3),
  ADD COLUMN document_cleanup_due_at timestamptz(3);
UPDATE bookings SET document_cancellation_enabled = true
WHERE service_starts_at > CURRENT_TIMESTAMP;
UPDATE bookings b SET document_cancellation_enabled = true FROM product_availability_policies p
WHERE b.product_id = p.product_id AND b.service_starts_at IS NULL AND b.service_date IS NOT NULL
  AND ((b.service_date + COALESCE(b.departure_local_time, p.local_start_time)::time) AT TIME ZONE p.time_zone) > CURRENT_TIMESTAMP;
ALTER TABLE bookings ALTER COLUMN document_cancellation_enabled SET DEFAULT true;

-- Preserve the source evidence before retiring the operational no-show state.
INSERT INTO administrative_audit_events (id, category, entity_type, entity_id, action, detail, created_at)
SELECT uuidv7(), 'BOOKING', 'BOOKING', id, 'LEGACY_NO_SHOW_RETIRED',
  json_build_object('previousExceptionStatus', exception_status, 'replacement', 'CANCELLED')::text, CURRENT_TIMESTAMP
FROM bookings WHERE exception_status = 'NO_SHOW';
INSERT INTO capacity_reservation_events(id, booking_id, status, actor_id, reason, created_at)
SELECT uuidv7(), booking_id, 'RELEASED', NULL, 'Legacy no-show converted to cancellation.', CURRENT_TIMESTAMP
FROM capacity_reservations WHERE booking_id IN (SELECT id FROM bookings WHERE exception_status = 'NO_SHOW')
  AND status IN ('HELD', 'CONFIRMED');
UPDATE capacity_reservations SET status = 'RELEASED' WHERE booking_id IN
  (SELECT id FROM bookings WHERE exception_status = 'NO_SHOW') AND status IN ('HELD', 'CONFIRMED');
UPDATE bookings SET exception_status = 'CANCELLED' WHERE exception_status = 'NO_SHOW';
-- Frozen snapshots and posted ledger entries remain historical evidence.
INSERT INTO administrative_audit_events (id, category, entity_type, entity_id, action, detail, created_at)
SELECT uuidv7(), 'BOOKING', 'BOOKING_EXCEPTION_CASE', id, 'LEGACY_NO_SHOW_CASE_RETIRED', to_jsonb(c)::text, CURRENT_TIMESTAMP
FROM booking_exception_cases c WHERE kind = 'NO_SHOW';
ALTER TABLE booking_exception_cases DISABLE TRIGGER booking_exception_case_final_guard;
UPDATE booking_exception_cases SET kind = 'CANCELLATION' WHERE kind = 'NO_SHOW';
ALTER TABLE booking_exception_cases ENABLE TRIGGER booking_exception_case_final_guard;
DELETE FROM product_exception_rules WHERE kind = 'NO_SHOW';

UPDATE bookings b SET document_closed_at = CASE WHEN b.exception_status = 'CANCELLED'
  THEN COALESCE((SELECT MAX(c.decided_at) FROM booking_exception_cases c
    WHERE c.booking_id = b.id AND c.status IN ('APPLIED','WAIVED','OVERRIDDEN')), b.updated_at)
  ELSE COALESCE(b.operational_completed_at, b.service_ends_at, b.updated_at) END
WHERE b.exception_status = 'CANCELLED' OR b.completion_status = 'COMPLETED';
UPDATE bookings SET document_cleanup_due_at = document_closed_at + INTERVAL '24 hours' WHERE document_closed_at IS NOT NULL;
CREATE INDEX bookings_document_cleanup_due_idx ON bookings(document_cleanup_due_at);

ALTER TABLE booking_documents ADD COLUMN purge_claimed_at timestamptz(3), ADD COLUMN purged_at timestamptz(3),
  ADD COLUMN purge_attempts integer NOT NULL DEFAULT 0, ADD COLUMN next_purge_at timestamptz(3);
CREATE INDEX booking_documents_purged_at_next_purge_at_idx ON booking_documents(purged_at, next_purge_at);

CREATE TABLE booking_cancellation_revisions (
  id uuid PRIMARY KEY DEFAULT uuidv7(), request_id uuid NOT NULL UNIQUE, request_hash varchar(64) NOT NULL,
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  case_id uuid NOT NULL REFERENCES booking_exception_cases(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  action varchar(20) NOT NULL CHECK (action IN ('FEE_EDIT','RESTORE')), reason varchar(1000) NOT NULL,
  before jsonb NOT NULL, after jsonb NOT NULL, created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX booking_cancellation_revisions_booking_id_created_at_idx ON booking_cancellation_revisions(booking_id, created_at);
CREATE INDEX booking_cancellation_revisions_case_id_idx ON booking_cancellation_revisions(case_id);
CREATE INDEX booking_cancellation_revisions_actor_id_idx ON booking_cancellation_revisions(actor_id);
CREATE FUNCTION booking_cancellation_revision_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Cancellation revisions are immutable.'; END; $$;
CREATE TRIGGER booking_cancellation_revision_mutation_guard BEFORE UPDATE OR DELETE ON booking_cancellation_revisions
FOR EACH ROW EXECUTE FUNCTION booking_cancellation_revision_immutable();
CREATE TRIGGER booking_cancellation_revision_truncate_guard BEFORE TRUNCATE ON booking_cancellation_revisions
FOR EACH STATEMENT EXECUTE FUNCTION booking_cancellation_revision_immutable();

CREATE OR REPLACE FUNCTION protect_decided_booking_exception_case() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE authorized boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'A decided booking exception is immutable.'; END IF;
  IF OLD.status <> 'PENDING' THEN
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.booking_cancellation_revisions r JOIN %I."user" u ON u.id=r.actor_id
      JOIN %I.bookings b ON b.id=r.booking_id AND b.version=(r.before->>''bookingVersion'')::integer
      WHERE r.id=($1->>''latestRevisionId'')::uuid AND r.case_id=$2 AND r.actor_id=$3 AND u.role=''PLATFORM_ADMIN''
        AND r.before->''cancellation''->>''status''=$4 AND r.after->''cancellation''->>''status''=$5
        AND (r.after->''cancellation''->>''finalAmount'')::numeric=$6
        AND r.reason=$7 AND (r.before->''cancellation''->>''finalAmount'')::numeric IS NOT DISTINCT FROM $8
        AND b.id=$9)', TG_TABLE_SCHEMA, TG_TABLE_SCHEMA, TG_TABLE_SCHEMA)
      INTO authorized USING NEW.decision_details, OLD.id, NEW.decided_by_id, OLD.status::text, NEW.status::text, NEW.final_amount, NEW.decision_reason, OLD.final_amount, OLD.booking_id;
    IF NOT authorized THEN RAISE EXCEPTION 'A decided booking exception is immutable outside an audited cancellation revision.'; END IF;
  END IF;
  IF NEW.booking_id<>OLD.booking_id OR NEW.kind<>OLD.kind OR NEW.request_note<>OLD.request_note OR NEW.proposed_amount<>OLD.proposed_amount OR
    NEW.policy_snapshot IS DISTINCT FROM OLD.policy_snapshot OR NEW.requested_by_id IS DISTINCT FROM OLD.requested_by_id OR
    NEW.requested_at<>OLD.requested_at OR NEW.currency_code<>OLD.currency_code OR NEW.automatic<>OLD.automatic OR
    NEW.affected_adult_count<>OLD.affected_adult_count OR NEW.affected_child_count<>OLD.affected_child_count OR
    NEW.affected_infant_count<>OLD.affected_infant_count OR NEW.affected_entitlement_amount IS DISTINCT FROM OLD.affected_entitlement_amount THEN
    RAISE EXCEPTION 'The submitted exception request is immutable.';
  END IF;
  RETURN NEW;
END; $$;

-- Reset the posting projection only through the new, immutable restore decision.
-- Ordinary writers still cannot change or erase an initial posting timestamp.
CREATE OR REPLACE FUNCTION protect_booking_financial_posted_at() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE authorized boolean := false;
BEGIN
  IF OLD.financial_posted_at IS NOT NULL AND NEW.financial_posted_at IS DISTINCT FROM OLD.financial_posted_at THEN
    IF NEW.financial_posted_at IS NULL AND OLD.exception_status = 'CANCELLED' AND NEW.exception_status = 'NONE' THEN
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.booking_cancellation_revisions r JOIN %I."user" u ON u.id=r.actor_id
        WHERE r.booking_id=$1 AND r.action=''RESTORE'' AND (r.before->>''bookingVersion'')::integer=$2
          AND r.actor_id=$3 AND u.role=''PLATFORM_ADMIN'')', TG_TABLE_SCHEMA, TG_TABLE_SCHEMA)
        INTO authorized USING OLD.id, OLD.version, NEW.updated_by_user_id;
    END IF;
    IF NOT authorized THEN RAISE EXCEPTION 'The initial booking financial posting time is immutable outside an audited restoration.'; END IF;
  END IF;
  RETURN NEW;
END; $$;

-- Re-evaluate existing upcoming bookings against the twelve-hour warning.
INSERT INTO booking_readiness_work (booking_id, requested_revision, status, next_attempt_at)
SELECT id, readiness_input_revision, 'PENDING', CURRENT_TIMESTAMP FROM bookings
WHERE approval_status = 'CONFIRMED' AND exception_status = 'NONE' AND completion_status <> 'COMPLETED'
ON CONFLICT (booking_id) DO UPDATE SET status = 'PENDING', next_attempt_at = CURRENT_TIMESTAMP;
COMMIT;
