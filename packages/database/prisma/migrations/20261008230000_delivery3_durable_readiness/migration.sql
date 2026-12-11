BEGIN;
ALTER TABLE bookings
  ADD COLUMN readiness_input_revision integer NOT NULL DEFAULT 1,
  ADD COLUMN readiness_evaluated_revision integer NOT NULL DEFAULT 0,
  ADD COLUMN readiness_evaluated_at timestamptz(3),
  ADD CONSTRAINT bookings_readiness_revision_check CHECK (
    readiness_input_revision >= 1 AND readiness_evaluated_revision >= 0
    AND readiness_evaluated_revision <= readiness_input_revision);
ALTER TABLE booking_documents ADD COLUMN review_version integer NOT NULL DEFAULT 0 CHECK (review_version >= 0);

CREATE TABLE booking_readiness_work (
  booking_id uuid PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE ON UPDATE CASCADE,
  requested_revision integer NOT NULL CHECK (requested_revision >= 1),
  status varchar(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'RETRY', 'ATTENTION')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_error_code varchar(60), last_error_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX booking_readiness_work_due_idx ON booking_readiness_work(status, next_attempt_at, booking_id);

CREATE TABLE booking_operational_notifications (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE ON UPDATE CASCADE,
  event_id uuid NOT NULL UNIQUE, title varchar(160) NOT NULL, body varchar(2000),
  audience varchar(10) NOT NULL CHECK (audience IN ('ADMIN', 'PARTNER', 'BOTH')),
  status varchar(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'RETRY', 'ATTENTION', 'DELIVERED')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_error_code varchar(60), last_error_at timestamptz(3), delivered_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT booking_operational_notification_delivery_check CHECK ((status = 'DELIVERED') = (delivered_at IS NOT NULL))
);
CREATE INDEX booking_operational_notifications_due_idx ON booking_operational_notifications(status, next_attempt_at, id);

-- No historical business/financial rows are backfilled or automatically repaired.
-- Existing records start with unknown evaluation provenance. Future committed input
-- changes enqueue atomically, including established amendment/cancellation writers.
CREATE FUNCTION booking_readiness_input_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (
    ROW(NEW.product_id, NEW.approval_status, NEW.exception_status, NEW.completion_status,
      NEW.business_rules_version, NEW.service_starts_at, NEW.service_ends_at,
      NEW.adult_count, NEW.child_count, NEW.infant_count, NEW.passengers,
      NEW.party_revision, NEW.pickup_hotel_name, NEW.room_number)
    IS DISTINCT FROM
    ROW(OLD.product_id, OLD.approval_status, OLD.exception_status, OLD.completion_status,
      OLD.business_rules_version, OLD.service_starts_at, OLD.service_ends_at,
      OLD.adult_count, OLD.child_count, OLD.infant_count, OLD.passengers,
      OLD.party_revision, OLD.pickup_hotel_name, OLD.room_number)
  ) THEN NEW.readiness_input_revision := OLD.readiness_input_revision + 1; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER booking_readiness_input_revision BEFORE UPDATE ON bookings
  FOR EACH ROW EXECUTE FUNCTION booking_readiness_input_revision();

CREATE FUNCTION booking_readiness_enqueue() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.readiness_input_revision IS DISTINCT FROM OLD.readiness_input_revision THEN
    EXECUTE format('INSERT INTO %I.booking_readiness_work (booking_id, requested_revision)
      VALUES ($1, $2) ON CONFLICT (booking_id) DO UPDATE SET requested_revision = EXCLUDED.requested_revision,
      status = ''PENDING'', attempts = 0, next_attempt_at = CURRENT_TIMESTAMP,
      last_error_code = NULL, last_error_at = NULL, updated_at = CURRENT_TIMESTAMP', TG_TABLE_SCHEMA)
      USING NEW.id, NEW.readiness_input_revision;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER booking_readiness_enqueue AFTER INSERT OR UPDATE ON bookings
  FOR EACH ROW EXECUTE FUNCTION booking_readiness_enqueue();

CREATE FUNCTION booking_readiness_related_input() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid;
BEGIN
  target := CASE WHEN TG_OP = 'DELETE' THEN OLD.booking_id ELSE NEW.booking_id END;
  -- Application writers acquire Booking before related rows. The revision/queue
  -- changes are part of this same transaction, including rollback on a crash.
  EXECUTE format('UPDATE %I.bookings SET readiness_input_revision = readiness_input_revision + 1 WHERE id = $1', TG_TABLE_SCHEMA) USING target;
  IF TG_OP = 'UPDATE' AND OLD.booking_id IS DISTINCT FROM NEW.booking_id THEN
    EXECUTE format('UPDATE %I.bookings SET readiness_input_revision = readiness_input_revision + 1 WHERE id = $1', TG_TABLE_SCHEMA) USING OLD.booking_id;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER booking_document_readiness_input AFTER INSERT OR UPDATE OR DELETE ON booking_documents
  FOR EACH ROW EXECUTE FUNCTION booking_readiness_related_input();
CREATE TRIGGER booking_waiver_readiness_input AFTER INSERT OR UPDATE OR DELETE ON booking_requirement_waivers
  FOR EACH ROW EXECUTE FUNCTION booking_readiness_related_input();
CREATE TRIGGER booking_snapshot_readiness_input AFTER INSERT ON booking_commercial_snapshots
  FOR EACH ROW EXECUTE FUNCTION booking_readiness_related_input();
CREATE TRIGGER booking_revision_readiness_input AFTER INSERT ON booking_commercial_revisions
  FOR EACH ROW EXECUTE FUNCTION booking_readiness_related_input();

CREATE FUNCTION booking_document_review_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.review_status, NEW.review_reason, NEW.reviewed_at, NEW.reviewed_by_user_id,
    NEW.removal_requested_at, NEW.removal_requested_by_user_id, NEW.deleted_at, NEW.passenger_ordinal, NEW.requirement_id)
    IS DISTINCT FROM ROW(OLD.review_status, OLD.review_reason, OLD.reviewed_at, OLD.reviewed_by_user_id,
    OLD.removal_requested_at, OLD.removal_requested_by_user_id, OLD.deleted_at, OLD.passenger_ordinal, OLD.requirement_id)
  THEN NEW.review_version := OLD.review_version + 1; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER booking_document_review_revision BEFORE UPDATE ON booking_documents
  FOR EACH ROW EXECUTE FUNCTION booking_document_review_revision();
COMMIT;
