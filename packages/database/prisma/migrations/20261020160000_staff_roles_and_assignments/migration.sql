BEGIN;

CREATE TABLE access_roles (
  id UUID PRIMARY KEY DEFAULT uuidv7(), workspace VARCHAR(16) NOT NULL,
  partner_company_id UUID REFERENCES partner_companies(id) ON DELETE RESTRICT,
  name VARCHAR(100) NOT NULL, description VARCHAR(500) NOT NULL DEFAULT '',
  permissions TEXT[] NOT NULL DEFAULT '{}', booking_scope VARCHAR(16) NOT NULL DEFAULT 'ALL',
  archived_at TIMESTAMPTZ(3), version INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CHECK ((workspace = 'PLATFORM' AND partner_company_id IS NULL) OR (workspace = 'PARTNER' AND partner_company_id IS NOT NULL)),
  CHECK (booking_scope IN ('ALL','ASSIGNED')), CHECK (version > 0)
);
CREATE INDEX access_roles_partner_company_id_workspace_idx ON access_roles(partner_company_id, workspace);
CREATE UNIQUE INDEX access_roles_scope_name_idx ON access_roles(workspace, COALESCE(partner_company_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name)) WHERE archived_at IS NULL;
ALTER TABLE "user" ADD COLUMN access_role_id UUID REFERENCES access_roles(id) ON DELETE RESTRICT,
  ADD COLUMN suspended_at TIMESTAMPTZ(3), ADD COLUMN access_expires_at TIMESTAMPTZ(3),
  ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX users_access_role_idx ON "user"(access_role_id);
ALTER TABLE "user" DROP CONSTRAINT user_role_allowed_check, DROP CONSTRAINT user_role_partner_check;
ALTER TABLE "user" ADD CONSTRAINT user_role_allowed_check CHECK (role IS NULL OR role IN ('PLATFORM_ADMIN','PARTNER_ADMIN','PLATFORM_STAFF','PARTNER_STAFF')),
  ADD CONSTRAINT user_role_partner_check CHECK (role IS NULL OR (role IN ('PLATFORM_ADMIN','PLATFORM_STAFF') AND partner_company_id IS NULL) OR (role IN ('PARTNER_ADMIN','PARTNER_STAFF') AND partner_company_id IS NOT NULL)),
  ADD CONSTRAINT user_staff_role_check CHECK ((role IN ('PLATFORM_STAFF','PARTNER_STAFF') AND access_role_id IS NOT NULL) OR (role IS DISTINCT FROM 'PLATFORM_STAFF' AND role IS DISTINCT FROM 'PARTNER_STAFF' AND access_role_id IS NULL));
CREATE TABLE staff_invitations (
  id UUID PRIMARY KEY DEFAULT uuidv7(), email VARCHAR(320) NOT NULL, name VARCHAR(200) NOT NULL,
  workspace VARCHAR(16) NOT NULL, partner_company_id UUID REFERENCES partner_companies(id) ON DELETE RESTRICT,
  access_role_id UUID NOT NULL REFERENCES access_roles(id) ON DELETE RESTRICT, token_hash CHAR(64) NOT NULL UNIQUE,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING', expires_at TIMESTAMPTZ(3) NOT NULL, access_expires_at TIMESTAMPTZ(3),
  created_by_user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT, accepted_at TIMESTAMPTZ(3), created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CHECK ((workspace = 'PLATFORM' AND partner_company_id IS NULL) OR (workspace = 'PARTNER' AND partner_company_id IS NOT NULL)),
  CHECK (status IN ('PENDING','ACCEPTED','REVOKED','EXPIRED'))
);
CREATE INDEX staff_invitations_partner_company_id_workspace_status_idx ON staff_invitations(partner_company_id, workspace, status);
CREATE UNIQUE INDEX staff_invitations_pending_email_idx ON staff_invitations(lower(email)) WHERE status = 'PENDING';
CREATE TABLE booking_staff_assignments (
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  assigned_by_user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(), PRIMARY KEY(booking_id,user_id)
);
CREATE INDEX booking_staff_assignments_user_id_booking_id_idx ON booking_staff_assignments(user_id,booking_id);
CREATE INDEX booking_staff_assignments_assigned_by_user_id_idx ON booking_staff_assignments(assigned_by_user_id);

CREATE FUNCTION validate_staff_user_workspace() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.access_role_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM access_roles r WHERE r.id=NEW.access_role_id AND r.archived_at IS NULL AND r.partner_company_id IS NOT DISTINCT FROM NEW.partner_company_id AND r.workspace=CASE WHEN NEW.role='PLATFORM_STAFF' THEN 'PLATFORM' ELSE 'PARTNER' END)
 THEN RAISE EXCEPTION 'Staff role must belong to the same workspace' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_staff_user_workspace BEFORE INSERT OR UPDATE ON "user" FOR EACH ROW EXECUTE FUNCTION validate_staff_user_workspace();
CREATE FUNCTION validate_staff_invitation_workspace() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM access_roles r WHERE r.id=NEW.access_role_id AND r.archived_at IS NULL AND r.partner_company_id IS NOT DISTINCT FROM NEW.partner_company_id AND r.workspace=NEW.workspace)
 THEN RAISE EXCEPTION 'Invitation role must belong to the same workspace' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_staff_invitation_workspace BEFORE INSERT OR UPDATE OF access_role_id,workspace,partner_company_id ON staff_invitations FOR EACH ROW EXECUTE FUNCTION validate_staff_invitation_workspace();

CREATE FUNCTION protect_last_workspace_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.role IS NULL OR OLD.role NOT IN ('PLATFORM_ADMIN','PARTNER_ADMIN') OR OLD.suspended_at IS NOT NULL OR OLD.access_expires_at <= now() THEN
   IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.role IS NOT DISTINCT FROM OLD.role AND NEW.partner_company_id IS NOT DISTINCT FROM OLD.partner_company_id AND NEW.suspended_at IS NULL AND NEW.access_expires_at IS NULL THEN RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('workspace-owner:' || COALESCE(OLD.partner_company_id::text,'PLATFORM'),0));
 IF NOT EXISTS (SELECT 1 FROM "user" u WHERE u.id<>OLD.id AND u.role=OLD.role AND u.partner_company_id IS NOT DISTINCT FROM OLD.partner_company_id AND u.suspended_at IS NULL AND (u.access_expires_at IS NULL OR u.access_expires_at>now()))
 THEN RAISE EXCEPTION 'The last active workspace owner cannot be removed, suspended or demoted' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
CREATE TRIGGER protect_last_workspace_owner BEFORE UPDATE OR DELETE ON "user" FOR EACH ROW EXECUTE FUNCTION protect_last_workspace_owner();

CREATE FUNCTION validate_booking_staff_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM "user" u JOIN bookings b ON b.id=NEW.booking_id WHERE u.id=NEW.user_id AND (u.role='PLATFORM_STAFF' OR (u.role='PARTNER_STAFF' AND u.partner_company_id=b.partner_company_id)))
 THEN RAISE EXCEPTION 'Booking assignee must be staff in the booking workspace' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_booking_staff_assignment BEFORE INSERT OR UPDATE ON booking_staff_assignments FOR EACH ROW EXECUTE FUNCTION validate_booking_staff_assignment();
CREATE FUNCTION assign_booking_creator_staff() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM "user" WHERE id=NEW.created_by_user_id AND role IN ('PLATFORM_STAFF','PARTNER_STAFF')) THEN
 INSERT INTO booking_staff_assignments(booking_id,user_id,assigned_by_user_id) VALUES(NEW.id,NEW.created_by_user_id,NEW.created_by_user_id);
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER assign_booking_creator_staff AFTER INSERT ON bookings FOR EACH ROW EXECUTE FUNCTION assign_booking_creator_staff();

CREATE FUNCTION user_has_permission(actor UUID, permission TEXT) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM "user" u LEFT JOIN access_roles r ON r.id=u.access_role_id WHERE u.id=actor
 AND u.suspended_at IS NULL AND (u.access_expires_at IS NULL OR u.access_expires_at>now())
 AND (u.role IN ('PLATFORM_ADMIN','PARTNER_ADMIN') OR (u.role IN ('PLATFORM_STAFF','PARTNER_STAFF') AND u.email_verified AND NOT u.must_change_password AND r.archived_at IS NULL AND permission=ANY(r.permissions))))
$$;
CREATE FUNCTION user_can_access_booking(actor UUID, booking UUID) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM "user" u JOIN bookings b ON b.id=booking LEFT JOIN access_roles r ON r.id=u.access_role_id WHERE u.id=actor
 AND (u.role IN ('PLATFORM_ADMIN','PLATFORM_STAFF') OR u.partner_company_id=b.partner_company_id)
 AND u.suspended_at IS NULL AND (u.access_expires_at IS NULL OR u.access_expires_at>now())
 AND (u.role IN ('PLATFORM_ADMIN','PARTNER_ADMIN') OR (u.role IN ('PLATFORM_STAFF','PARTNER_STAFF') AND (r.booking_scope='ALL' OR EXISTS(SELECT 1 FROM booking_staff_assignments a WHERE a.booking_id=b.id AND a.user_id=u.id)))))
$$;

ALTER TABLE disputes ADD COLUMN booking_id UUID REFERENCES bookings(id) ON DELETE RESTRICT;
CREATE INDEX disputes_booking_id_idx ON disputes(booking_id);
CREATE FUNCTION derive_dispute_booking() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 NEW.booking_id := CASE NEW.target_type::text WHEN 'BOOKING' THEN NEW.target_id
 WHEN 'COLLECTION' THEN (SELECT booking_id FROM booking_customer_collections WHERE id=NEW.target_id)
 WHEN 'PAYMENT' THEN (SELECT booking_id FROM partner_money_transfers WHERE id=NEW.target_id)
 WHEN 'PAYOUT' THEN (SELECT booking_id FROM partner_money_transfers WHERE id=NEW.target_id)
 WHEN 'ADJUSTMENT' THEN (SELECT booking_id FROM ledger_entries WHERE id=NEW.target_id)
 WHEN 'STATEMENT_LINE' THEN (SELECT booking_id FROM partner_statement_lines WHERE id=NEW.target_id)
 ELSE NULL END;
 RETURN NEW;
END $$;
-- booking_id is derived on every write, never supplied by a caller. Exclude
-- only that derived field from the original immutable-identity comparison.
CREATE OR REPLACE FUNCTION protect_disputes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (to_jsonb(NEW)-'status'-'updated_at'-'booking_id') = (to_jsonb(OLD)-'status'-'updated_at'-'booking_id') THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Dispute identity and opening reason are immutable.';
END $$;
CREATE TRIGGER derive_dispute_booking BEFORE INSERT OR UPDATE ON disputes FOR EACH ROW EXECUTE FUNCTION derive_dispute_booking();
UPDATE disputes SET target_id=target_id;
DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=current_schema()
 AND p.proname IN ('validate_staff_user_workspace','validate_staff_invitation_workspace','protect_last_workspace_owner','validate_booking_staff_assignment','assign_booking_creator_staff','user_has_permission','user_can_access_booking','derive_dispute_booking')
 LOOP EXECUTE format('ALTER FUNCTION %s SET search_path TO %I, pg_catalog',f.oid::regprocedure,current_schema()); END LOOP;
END $$;


ALTER TABLE notifications ADD COLUMN required_permission VARCHAR(100) NOT NULL DEFAULT 'OWNER', ADD COLUMN booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL;
CREATE INDEX notifications_staff_scope_idx ON notifications(recipient_user_id,required_permission,booking_id);
CREATE FUNCTION classify_notification_access() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE src TEXT := lower(NEW.source_entity_type); link TEXT := regexp_replace(NEW.deep_link,'^/partner/','/'); target UUID; actor_role TEXT; scope TEXT;
BEGIN
 NEW.required_permission := CASE WHEN link LIKE '/approvals%' THEN 'approvals.view' WHEN link LIKE '/bookings%' THEN 'bookings.view' WHEN link LIKE '/pickups%' THEN 'pickups.view' WHEN link LIKE '/statements%' THEN 'statements.view' WHEN link LIKE '/finance%' THEN 'finance.view' WHEN link LIKE '/wallet%' THEN 'wallet.view' WHEN link LIKE '/disputes%' THEN 'disputes.view' WHEN link LIKE '/partners%' THEN 'partners.view' WHEN link LIKE '/settings%' THEN 'settings.view' ELSE 'OWNER' END;
 target := substring(NEW.deep_link from '[?&](?:messageBookingId|bookingId|draftId|collectionBookingId)=([0-9a-fA-F-]{36})')::uuid;
 IF target IS NULL THEN
  IF src IN ('booking','booking_financial_review') THEN target:=NEW.source_entity_id;
  ELSIF src IN ('booking_lifecycle_event','booking_event') THEN SELECT booking_id INTO target FROM booking_lifecycle_events WHERE id=NEW.source_entity_id;
  ELSIF src IN ('pickup_assignment_event','booking_pickup_assignment_event') THEN SELECT booking_id INTO target FROM booking_pickup_assignment_events WHERE id=NEW.source_entity_id;
  ELSIF src IN ('exception_request','exception_decision') THEN SELECT booking_id INTO target FROM booking_exception_cases WHERE id=NEW.source_entity_id;
  ELSIF src='dispute' THEN SELECT booking_id INTO target FROM disputes WHERE id=NEW.source_entity_id;
  ELSIF src='dispute_event' THEN SELECT d.booking_id INTO target FROM dispute_events e JOIN disputes d ON d.id=e.dispute_id WHERE e.id=NEW.source_entity_id;
  ELSIF src='business_message' THEN SELECT COALESCE(m.booking_id,d.booking_id) INTO target FROM business_messages m LEFT JOIN disputes d ON d.id=m.dispute_id WHERE m.id=NEW.source_entity_id;
  END IF;
 END IF;
 IF target IS NOT NULL AND EXISTS(SELECT 1 FROM bookings WHERE id=target) THEN NEW.booking_id:=target; END IF;
 IF src='booking_financial_review' THEN NEW.required_permission:='collections.view'; END IF;
 SELECT u.role,r.booking_scope INTO actor_role,scope FROM "user" u LEFT JOIN access_roles r ON r.id=u.access_role_id WHERE u.id=NEW.recipient_user_id;
 IF actor_role IN ('PLATFORM_STAFF','PARTNER_STAFF') AND (NOT user_has_permission(NEW.recipient_user_id,NEW.required_permission) OR (NEW.booking_id IS NOT NULL AND NOT user_can_access_booking(NEW.recipient_user_id,NEW.booking_id)) OR (scope='ASSIGNED' AND NEW.booking_id IS NULL)) THEN RETURN NULL; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER classify_notification_access BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION classify_notification_access();
-- Preserve the existing event triggers and include staff who can open their target.
CREATE FUNCTION fanout_notification_to_staff() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original "user"%ROWTYPE;
BEGIN
 SELECT * INTO original FROM "user" WHERE id=NEW.recipient_user_id;
 IF original.role NOT IN ('PLATFORM_ADMIN','PARTNER_ADMIN') OR NEW.source_entity_type IN ('WALLET_EVENT','partner_wallet','booking_event','partner_company','dispute','partner_statement','BUSINESS_MESSAGE') THEN RETURN NEW; END IF;
 INSERT INTO notifications(recipient_user_id,category,priority,title,body,deep_link,source_entity_type,source_entity_id,required_permission,booking_id)
 SELECT u.id,NEW.category,NEW.priority,NEW.title,NEW.body,NEW.deep_link,NEW.source_entity_type,NEW.source_entity_id,NEW.required_permission,NEW.booking_id
 FROM "user" u LEFT JOIN access_roles r ON r.id=u.access_role_id LEFT JOIN notification_preferences p ON p.user_id=u.id AND p.category=NEW.category
 WHERE u.role=replace(original.role,'_ADMIN','_STAFF') AND u.partner_company_id IS NOT DISTINCT FROM original.partner_company_id
 AND COALESCE(p.enabled,true) AND user_has_permission(u.id,NEW.required_permission)
 AND (NEW.booking_id IS NULL OR user_can_access_booking(u.id,NEW.booking_id)) AND (r.booking_scope='ALL' OR NEW.booking_id IS NOT NULL)
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER fanout_notification_to_staff AFTER INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION fanout_notification_to_staff();
DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=current_schema() AND p.proname IN ('classify_notification_access','fanout_notification_to_staff')
 LOOP EXECUTE format('ALTER FUNCTION %s SET search_path TO %I, pg_catalog',f.oid::regprocedure,current_schema()); END LOOP;
END $$;

COMMIT;
