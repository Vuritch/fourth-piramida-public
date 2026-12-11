BEGIN;
SET LOCAL lock_timeout = '5s';
-- Forward-only update: retain the checksums of migrations already applied locally.
CREATE OR REPLACE FUNCTION notify_dispute_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d disputes%ROWTYPE; actor_role TEXT; to_platform BOOLEAN;
BEGIN
 SELECT * INTO d FROM disputes WHERE id=NEW.dispute_id;
 SELECT role INTO actor_role FROM "user" WHERE id=NEW.actor_id;
 to_platform := CASE WHEN NEW.action IN ('OPEN','REOPEN') THEN actor_role IN ('PARTNER_ADMIN','PARTNER_STAFF')
   ELSE NEW.action IN ('RESPOND','ASSIGN','ESCALATE') END;
 INSERT INTO notifications(recipient_user_id,category,priority,title,body,deep_link,source_entity_type,source_entity_id)
 SELECT u.id,'DISPUTE','HIGH',CASE NEW.action WHEN 'OPEN' THEN 'New dispute opened' WHEN 'REQUEST_PARTNER' THEN 'Partner evidence requested' WHEN 'RESOLVE' THEN 'Dispute resolved' WHEN 'REJECT' THEN 'Dispute rejected' WHEN 'RESPOND' THEN 'Partner response received' WHEN 'REVIEW' THEN 'Dispute under review' WHEN 'REOPEN' THEN 'Dispute reopened' WHEN 'ASSIGN' THEN 'Dispute assigned' WHEN 'ESCALATE' THEN 'Dispute escalation requested' WHEN 'LINK_CORRECTION' THEN 'Dispute correction linked' ELSE 'Dispute update' END,left(d.subject || ': ' || coalesce(NEW.note,''),1000),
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
DO $$ DECLARE s TEXT:=current_schema(); BEGIN
 EXECUTE format('ALTER FUNCTION %I.notify_dispute_event() SET search_path = %I, pg_catalog',s,s);
END $$;
COMMIT;
