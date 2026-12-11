BEGIN;
SET LOCAL lock_timeout = '5s';

-- Statement events are the single transactional source of lifecycle notices.
-- Staff recipients are selected independently of an owner's preferences.
CREATE OR REPLACE FUNCTION notify_statement_event() RETURNS TRIGGER AS $$
DECLARE partner_id UUID; partner_status TEXT; target_path TEXT;
BEGIN
  IF NEW.action NOT IN ('ISSUE', 'DISPUTE', 'RESOLVE', 'ACCEPT') THEN RETURN NEW; END IF;
  SELECT s.partner_company_id, c.status::text INTO partner_id, partner_status
    FROM partner_statements s JOIN partner_companies c ON c.id=s.partner_company_id
    WHERE s.id=NEW.statement_id;
  target_path := CASE WHEN NEW.action IN ('ISSUE','RESOLVE') THEN '/partner/statements' ELSE '/statements' END;
  INSERT INTO notifications(recipient_user_id,category,priority,title,body,deep_link,source_entity_type,source_entity_id)
  SELECT u.id,'STATEMENT',CASE WHEN NEW.action IN ('DISPUTE','RESOLVE') THEN 'HIGH'::notification_priority ELSE 'NORMAL'::notification_priority END,
    'Statement ' || lower(NEW.action),'A Partner statement has a new review action.',
    target_path || '?statementId=' || NEW.statement_id::text,'STATEMENT_EVENT',NEW.id
  FROM "user" u LEFT JOIN access_roles r ON r.id=u.access_role_id
    LEFT JOIN notification_preferences p ON p.user_id=u.id AND p.category='STATEMENT'
  WHERE u.id<>NEW.actor_id AND COALESCE(p.enabled,true)
    AND user_has_permission(u.id,'statements.view')
    AND (u.role IN ('PLATFORM_ADMIN','PARTNER_ADMIN') OR r.booking_scope='ALL')
    AND ((NEW.action IN ('ISSUE','RESOLVE') AND partner_status='ACTIVE'
      AND u.role IN ('PARTNER_ADMIN','PARTNER_STAFF') AND u.partner_company_id=partner_id)
      OR (NEW.action IN ('DISPUTE','ACCEPT') AND u.role IN ('PLATFORM_ADMIN','PLATFORM_STAFF')))
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Keep fanout for existing non-statement event producers. Statement audiences
-- above already include eligible staff, so owner delivery must not fan out again.
CREATE OR REPLACE FUNCTION fanout_notification_to_staff() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original "user"%ROWTYPE;
BEGIN
 SELECT * INTO original FROM "user" WHERE id=NEW.recipient_user_id;
 IF original.role NOT IN ('PLATFORM_ADMIN','PARTNER_ADMIN') OR NEW.source_entity_type IN ('STATEMENT_EVENT','WALLET_EVENT','partner_wallet','booking_event','partner_company','dispute','partner_statement','BUSINESS_MESSAGE') THEN RETURN NEW; END IF;
 INSERT INTO notifications(recipient_user_id,category,priority,title,body,deep_link,source_entity_type,source_entity_id,required_permission,booking_id)
 SELECT u.id,NEW.category,NEW.priority,NEW.title,NEW.body,NEW.deep_link,NEW.source_entity_type,NEW.source_entity_id,NEW.required_permission,NEW.booking_id
 FROM "user" u LEFT JOIN access_roles r ON r.id=u.access_role_id LEFT JOIN notification_preferences p ON p.user_id=u.id AND p.category=NEW.category
 WHERE u.role=replace(original.role,'_ADMIN','_STAFF') AND u.partner_company_id IS NOT DISTINCT FROM original.partner_company_id
 AND COALESCE(p.enabled,true) AND user_has_permission(u.id,NEW.required_permission)
 AND (NEW.booking_id IS NULL OR user_can_access_booking(u.id,NEW.booking_id)) AND (r.booking_scope='ALL' OR NEW.booking_id IS NOT NULL)
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
DO $$ DECLARE target_schema TEXT := current_schema(); BEGIN
 EXECUTE format('ALTER FUNCTION %I.notify_statement_event() SET search_path = %I, pg_catalog',target_schema,target_schema);
 EXECUTE format('ALTER FUNCTION %I.fanout_notification_to_staff() SET search_path = %I, pg_catalog',target_schema,target_schema);
END $$;

-- Correct historic application-produced links and their derived capability.
-- Preserve IDs, text and read state; never alter statement/ledger history.
UPDATE notifications n SET
 deep_link=CASE WHEN u.role IN ('PARTNER_ADMIN','PARTNER_STAFF') THEN '/partner/statements' ELSE '/statements' END || '?statementId=' || s.id::text,
 required_permission='statements.view'
FROM partner_statements s, "user" u
WHERE n.recipient_user_id=u.id AND n.source_entity_type='partner_statement' AND n.source_entity_id=s.id
 AND (u.role IN ('PLATFORM_ADMIN','PLATFORM_STAFF') OR u.partner_company_id=s.partner_company_id)
 AND (n.deep_link LIKE '/partner/finance/statements/%' OR n.deep_link LIKE '/platform/finance/statements/%');

-- Archive only demonstrable duplicate cards from the same event/transaction.
-- Keep every original row available in archive/history.
UPDATE notifications old SET archived_at=now()
WHERE old.source_entity_type='partner_statement' AND old.category='STATEMENT' AND old.archived_at IS NULL
 AND EXISTS(SELECT 1 FROM partner_statement_events e JOIN notifications canonical
   ON canonical.source_entity_type='STATEMENT_EVENT' AND canonical.source_entity_id=e.id
   AND canonical.recipient_user_id=old.recipient_user_id AND canonical.category=old.category
   WHERE e.statement_id=old.source_entity_id AND canonical.created_at=old.created_at
    AND e.action=CASE old.title WHEN 'New statement issued' THEN 'ISSUE' WHEN 'Statement accepted & signed' THEN 'ACCEPT'
      WHEN 'Statement dispute submitted' THEN 'DISPUTE' WHEN 'Statement dispute resolved' THEN 'RESOLVE' ELSE '' END);
COMMIT;
