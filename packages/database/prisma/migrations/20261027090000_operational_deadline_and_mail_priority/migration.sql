BEGIN;
ALTER TABLE booking_readiness_work ADD COLUMN deadline_at timestamptz(3);
CREATE INDEX booking_readiness_work_deadline_idx ON booking_readiness_work(status, deadline_at DESC, booking_id);

CREATE FUNCTION booking_readiness_work_deadline() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE booking record;
BEGIN
  EXECUTE format('SELECT approval_status, exception_status, completion_status, service_starts_at FROM %I.bookings WHERE id=$1', TG_TABLE_SCHEMA)
    INTO booking USING NEW.booking_id;
  NEW.deadline_at := CASE WHEN booking.approval_status = 'CONFIRMED' AND booking.exception_status = 'NONE'
    AND booking.completion_status <> 'COMPLETED' AND booking.service_starts_at IS NOT NULL
    THEN CASE WHEN NEW.next_attempt_at >= booking.service_starts_at THEN booking.service_starts_at
      ELSE booking.service_starts_at - interval '12 hours' END ELSE NULL END;
  RETURN NEW;
END $$;
CREATE TRIGGER booking_readiness_work_deadline BEFORE INSERT OR UPDATE OF next_attempt_at, requested_revision ON booking_readiness_work
  FOR EACH ROW EXECUTE FUNCTION booking_readiness_work_deadline();
UPDATE booking_readiness_work w SET deadline_at = CASE WHEN b.approval_status='CONFIRMED' AND b.exception_status='NONE'
  AND b.completion_status<>'COMPLETED' THEN CASE WHEN w.next_attempt_at>=b.service_starts_at THEN b.service_starts_at
    ELSE b.service_starts_at-interval '12 hours' END ELSE NULL END FROM bookings b WHERE b.id=w.booking_id;

ALTER TABLE outbound_mail ADD COLUMN classification varchar(20), ADD COLUMN priority integer NOT NULL DEFAULT 0;
ALTER TABLE outbound_mail ADD CONSTRAINT outbound_mail_priority_check CHECK(priority BETWEEN 0 AND 100);
CREATE INDEX outbound_mail_priority_idx ON outbound_mail(status, priority DESC, next_attempt_at, id);
COMMIT;
