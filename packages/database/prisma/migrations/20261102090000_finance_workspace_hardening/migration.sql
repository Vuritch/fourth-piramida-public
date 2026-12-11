BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TYPE dispute_target_type ADD VALUE IF NOT EXISTS 'WALLET_TOP_UP';
ALTER TYPE dispute_target_type ADD VALUE IF NOT EXISTS 'WALLET_OPERATION';
ALTER TYPE dispute_target_type ADD VALUE IF NOT EXISTS 'WALLET_PAYOUT';
ALTER TABLE partner_statements ADD COLUMN booking_snapshots JSONB;
ALTER TABLE disputes ADD COLUMN assigned_to_user_id UUID REFERENCES "user"(id) ON DELETE RESTRICT,
  ADD COLUMN correction_ledger_entry_id UUID REFERENCES ledger_entries(id) ON DELETE RESTRICT;
CREATE INDEX disputes_assigned_to_user_id_idx ON disputes(assigned_to_user_id);
ALTER TABLE dispute_attachments ADD COLUMN upload_request_id UUID, ADD COLUMN request_hash VARCHAR(64);
CREATE UNIQUE INDEX dispute_attachment_upload_retry_key ON dispute_attachments(dispute_id,uploaded_by_user_id,upload_request_id);

CREATE OR REPLACE FUNCTION protect_disputes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (to_jsonb(NEW)-'status'-'updated_at'-'booking_id'-'assigned_to_user_id'-'correction_ledger_entry_id') =
    (to_jsonb(OLD)-'status'-'updated_at'-'booking_id'-'assigned_to_user_id'-'correction_ledger_entry_id') THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Dispute identity and opening reason are immutable.';
END $$;
CREATE FUNCTION protect_statement_booking_context() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.booking_snapshots IS DISTINCT FROM OLD.booking_snapshots THEN
   RAISE EXCEPTION 'Statement booking context is immutable; historical context must not be invented.';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER statement_booking_context_guard BEFORE UPDATE ON partner_statements FOR EACH ROW EXECUTE FUNCTION protect_statement_booking_context();

-- One event is one notice. Staff eligibility is independent of owner preferences.
DROP TRIGGER dispute_opened_notification ON disputes;
CREATE OR REPLACE FUNCTION notify_dispute_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d disputes%ROWTYPE; actor_role TEXT; to_platform BOOLEAN;
BEGIN
 SELECT * INTO d FROM disputes WHERE id=NEW.dispute_id;
 SELECT role INTO actor_role FROM "user" WHERE id=NEW.actor_id;
 to_platform := CASE WHEN NEW.action IN ('OPEN','REOPEN') THEN actor_role IN ('PARTNER_ADMIN','PARTNER_STAFF')
   ELSE NEW.action IN ('RESPOND','ASSIGN','ESCALATE','LINK_CORRECTION') END;
 INSERT INTO notifications(recipient_user_id,category,priority,title,body,deep_link,source_entity_type,source_entity_id)
 SELECT u.id,'DISPUTE','HIGH','Dispute ' || lower(NEW.action),left(d.subject || ': ' || coalesce(NEW.note,''),1000),
   CASE WHEN to_platform THEN '/disputes?id=' ELSE '/partner/disputes?id=' END || d.id::text,'DISPUTE_EVENT',NEW.id
 FROM "user" u LEFT JOIN access_roles r ON r.id=u.access_role_id
 LEFT JOIN notification_preferences p ON p.user_id=u.id AND p.category='DISPUTE'
 WHERE u.id<>NEW.actor_id AND coalesce(p.enabled,true) AND user_has_permission(u.id,'disputes.view')
 AND (u.role IN ('PLATFORM_ADMIN','PARTNER_ADMIN') OR r.booking_scope='ALL' OR
   (d.booking_id IS NOT NULL AND user_can_access_booking(u.id,d.booking_id)))
 AND ((to_platform AND u.role IN ('PLATFORM_ADMIN','PLATFORM_STAFF')) OR
   (NOT to_platform AND u.role IN ('PARTNER_ADMIN','PARTNER_STAFF') AND u.partner_company_id=d.partner_company_id))
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION fanout_notification_to_staff() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original "user"%ROWTYPE;
BEGIN
 SELECT * INTO original FROM "user" WHERE id=NEW.recipient_user_id;
 IF original.role NOT IN ('PLATFORM_ADMIN','PARTNER_ADMIN') OR NEW.source_entity_type IN ('DISPUTE_EVENT','DISPUTE','STATEMENT_EVENT','WALLET_EVENT','partner_wallet','booking_event','partner_company','dispute','partner_statement','BUSINESS_MESSAGE') THEN RETURN NEW; END IF;
 INSERT INTO notifications(recipient_user_id,category,priority,title,body,deep_link,source_entity_type,source_entity_id,required_permission,booking_id)
 SELECT u.id,NEW.category,NEW.priority,NEW.title,NEW.body,NEW.deep_link,NEW.source_entity_type,NEW.source_entity_id,NEW.required_permission,NEW.booking_id
 FROM "user" u LEFT JOIN access_roles r ON r.id=u.access_role_id LEFT JOIN notification_preferences p ON p.user_id=u.id AND p.category=NEW.category
 WHERE u.role=replace(original.role,'_ADMIN','_STAFF') AND u.partner_company_id IS NOT DISTINCT FROM original.partner_company_id
 AND COALESCE(p.enabled,true) AND user_has_permission(u.id,NEW.required_permission)
 AND (NEW.booking_id IS NULL OR user_can_access_booking(u.id,NEW.booking_id)) AND (r.booking_scope='ALL' OR NEW.booking_id IS NOT NULL)
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
DO $$ DECLARE s TEXT := current_schema(); BEGIN
 EXECUTE format('ALTER FUNCTION %I.notify_dispute_event() SET search_path = %I, pg_catalog',s,s);
 EXECUTE format('ALTER FUNCTION %I.fanout_notification_to_staff() SET search_path = %I, pg_catalog',s,s);
END $$;
UPDATE notifications n SET deep_link=CASE WHEN u.role IN ('PARTNER_ADMIN','PARTNER_STAFF') THEN '/partner/disputes?id=' ELSE '/disputes?id=' END || d.id::text,
 required_permission='disputes.view'
FROM disputes d, "user" u WHERE u.id=n.recipient_user_id AND lower(n.source_entity_type)='dispute' AND n.source_entity_id=d.id
 AND (u.role IN ('PLATFORM_ADMIN','PLATFORM_STAFF') OR u.partner_company_id=d.partner_company_id);
-- Preserve every historic card; archive only a duplicate with an exact event timestamp.
UPDATE notifications n SET archived_at=now() WHERE n.source_entity_type='dispute' AND n.archived_at IS NULL
 AND EXISTS(SELECT 1 FROM dispute_events e JOIN notifications c ON c.source_entity_type IN ('DISPUTE','DISPUTE_EVENT')
 AND c.recipient_user_id=n.recipient_user_id AND c.category=n.category AND c.created_at=n.created_at
 WHERE e.dispute_id=n.source_entity_id AND (c.source_entity_id=e.id OR e.action='OPEN' AND c.source_entity_id=e.dispute_id));
COMMIT;
