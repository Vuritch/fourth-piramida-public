-- Forward-only guards for the previously introduced confirmation workflow.
ALTER TABLE booking_collection_confirmation_requests
  ADD CONSTRAINT collection_confirmation_amount_check CHECK (amount > 0) NOT VALID,
  ADD CONSTRAINT collection_confirmation_kind_check CHECK (kind IN ('PAYMENT', 'REFUND')) NOT VALID,
  ADD CONSTRAINT collection_confirmation_status_check CHECK (status IN ('PENDING','APPROVED','CANCELLED')) NOT VALID,
  ADD CONSTRAINT collection_confirmation_currency_check CHECK (currency_code ~ '^[A-Z]{3}$') NOT VALID,
  ADD CONSTRAINT collection_confirmation_receipt_fk FOREIGN KEY (receipt_id) REFERENCES finance_receipts(id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX collection_confirmation_receipt_key ON booking_collection_confirmation_requests(receipt_id) WHERE receipt_id IS NOT NULL;

CREATE FUNCTION guard_collection_confirmation() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE c booking_customer_collections%ROWTYPE;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Collection confirmation history is immutable.'; END IF;
  IF NOT EXISTS(SELECT 1 FROM bookings WHERE id=NEW.booking_id AND partner_company_id=NEW.partner_company_id) THEN
    RAISE EXCEPTION 'Collection confirmation company does not own the booking.';
  END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.status<>'PENDING' OR NEW.status='PENDING' OR
      (to_jsonb(NEW)-ARRAY['status','approved_by_user_id','approved_at','cancelled_at','collection_id','updated_at']) IS DISTINCT FROM
      (to_jsonb(OLD)-ARRAY['status','approved_by_user_id','approved_at','cancelled_at','collection_id','updated_at']) THEN
      RAISE EXCEPTION 'Collection confirmation identity and final decisions are immutable.';
    END IF;
  ELSIF NEW.status<>'PENDING' THEN RAISE EXCEPTION 'A collection confirmation must start pending.';
  END IF;
  IF NEW.status='PENDING' AND (NEW.approved_by_user_id IS NOT NULL OR NEW.approved_at IS NOT NULL OR NEW.cancelled_at IS NOT NULL OR NEW.collection_id IS NOT NULL)
    OR NEW.status='CANCELLED' AND (NEW.cancelled_at IS NULL OR NEW.approved_at IS NOT NULL OR NEW.approved_by_user_id IS NOT NULL OR NEW.collection_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Collection confirmation decision metadata is invalid.';
  END IF;
  IF NEW.status='APPROVED' THEN
    IF NOT EXISTS(SELECT 1 FROM "user" WHERE id=NEW.approved_by_user_id AND partner_company_id=NEW.partner_company_id AND role IN ('PARTNER_ADMIN','PARTNER_STAFF')) THEN
      RAISE EXCEPTION 'Only the owning partner can approve a collection confirmation.';
    END IF;
    SELECT * INTO c FROM booking_customer_collections WHERE id=NEW.collection_id;
    IF NEW.approved_at IS NULL OR NEW.approved_by_user_id IS NULL OR NEW.cancelled_at IS NOT NULL OR c.id IS NULL
      OR c.booking_id<>NEW.booking_id OR c.collector<>NEW.collector OR c.kind<>NEW.kind OR c.currency_code<>NEW.currency_code
      OR c.signed_amount<>(CASE WHEN NEW.kind='REFUND' THEN -NEW.amount ELSE NEW.amount END)
      OR c.recorded_by_user_id<>NEW.requested_by_user_id THEN
      RAISE EXCEPTION 'An approved confirmation must match its immutable collection.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER collection_confirmation_guard BEFORE INSERT OR UPDATE OR DELETE ON booking_collection_confirmation_requests FOR EACH ROW EXECUTE FUNCTION guard_collection_confirmation();

-- Runs after the common notification classifier; no broader booking capability
-- may expose collection notices after the corresponding financial grant is removed.
CREATE FUNCTION restrict_collection_confirmation_notification() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE actor_role text;
BEGIN
  IF lower(NEW.source_entity_type)<>'booking_collection_confirmation' THEN RETURN NEW; END IF;
  NEW.required_permission:='collections.view';
  SELECT role INTO actor_role FROM "user" WHERE id=NEW.recipient_user_id;
  IF actor_role IN ('PLATFORM_STAFF','PARTNER_STAFF') AND
    (NOT user_has_permission(NEW.recipient_user_id,'collections.view') OR NEW.booking_id IS NULL OR NOT user_can_access_booking(NEW.recipient_user_id,NEW.booking_id)) THEN RETURN NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER z_collection_confirmation_notification BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION restrict_collection_confirmation_notification();
