BEGIN;
-- Forward correction preserves applied migration 117 and all existing rows.
-- Only trigger functions change; no historical readiness/finance data is repaired.

CREATE OR REPLACE FUNCTION booking_readiness_input_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (
    ROW(NEW.product_id, NEW.approval_status, NEW.exception_status, NEW.completion_status,
      NEW.business_rules_version, NEW.service_starts_at, NEW.service_ends_at, NEW.service_date, NEW.departure_local_time,
      NEW.adult_count, NEW.child_count, NEW.infant_count, NEW.passengers,
      NEW.party_revision, NEW.pickup_hotel_name, NEW.room_number)
    IS DISTINCT FROM
    ROW(OLD.product_id, OLD.approval_status, OLD.exception_status, OLD.completion_status,
      OLD.business_rules_version, OLD.service_starts_at, OLD.service_ends_at, OLD.service_date, OLD.departure_local_time,
      OLD.adult_count, OLD.child_count, OLD.infant_count, OLD.passengers,
      OLD.party_revision, OLD.pickup_hotel_name, OLD.room_number)
  ) THEN NEW.readiness_input_revision := OLD.readiness_input_revision + 1; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION booking_readiness_related_input() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; initial_revision integer;
BEGIN
  target := CASE WHEN TG_OP = 'DELETE' THEN OLD.booking_id ELSE NEW.booking_id END;
  IF TG_TABLE_NAME = 'booking_commercial_snapshots' AND TG_OP = 'INSERT' THEN
    -- Initial policy publication must be durable, but a never-evaluated Booking
    -- already has a pending input revision. Locking it prevents a worker from
    -- evaluating the old policy concurrently. Do not rewrite its returned/history
    -- metadata merely for first snapshot publication; enqueue that revision.
    EXECUTE format('SELECT readiness_input_revision FROM %I.bookings
      WHERE id = $1 AND readiness_evaluated_revision = 0 AND readiness_evaluated_at IS NULL
      FOR UPDATE', TG_TABLE_SCHEMA) INTO initial_revision USING target;
    IF initial_revision IS NOT NULL THEN
      EXECUTE format('INSERT INTO %I.booking_readiness_work (booking_id, requested_revision)
        VALUES ($1, $2) ON CONFLICT (booking_id) DO UPDATE SET requested_revision = EXCLUDED.requested_revision,
        status = ''PENDING'', attempts = 0, next_attempt_at = CURRENT_TIMESTAMP,
        last_error_code = NULL, last_error_at = NULL, updated_at = CURRENT_TIMESTAMP', TG_TABLE_SCHEMA)
        USING target, initial_revision;
      RETURN NEW;
    END IF;
  END IF;
  -- Application writers acquire Booking before related rows. The revision/queue
  -- changes are part of this same transaction, including rollback on a crash.
  EXECUTE format('UPDATE %I.bookings SET readiness_input_revision = readiness_input_revision + 1 WHERE id = $1', TG_TABLE_SCHEMA) USING target;
  IF TG_OP = 'UPDATE' AND OLD.booking_id IS DISTINCT FROM NEW.booking_id THEN
    EXECUTE format('UPDATE %I.bookings SET readiness_input_revision = readiness_input_revision + 1 WHERE id = $1', TG_TABLE_SCHEMA) USING OLD.booking_id;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
COMMIT;
