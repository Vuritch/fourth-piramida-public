BEGIN;
SET LOCAL lock_timeout = '5s';

-- Upgrade statement event notifications with clear, friendly English copy
CREATE OR REPLACE FUNCTION notify_statement_event() RETURNS TRIGGER AS $$
DECLARE partner_id UUID; partner_status TEXT; target_path TEXT;
DECLARE n_title TEXT; n_body TEXT;
BEGIN
  IF NEW.action NOT IN ('ISSUE', 'DISPUTE', 'RESOLVE', 'ACCEPT') THEN RETURN NEW; END IF;
  SELECT s.partner_company_id, c.status::text INTO partner_id, partner_status
    FROM partner_statements s JOIN partner_companies c ON c.id=s.partner_company_id
    WHERE s.id=NEW.statement_id;
  target_path := CASE WHEN NEW.action IN ('ISSUE','RESOLVE') THEN '/partner/statements' ELSE '/statements' END;

  n_title := CASE NEW.action
    WHEN 'ISSUE' THEN 'New monthly statement ready'
    WHEN 'ACCEPT' THEN 'Statement accepted by partner'
    WHEN 'DISPUTE' THEN 'Statement dispute submitted'
    WHEN 'RESOLVE' THEN 'Statement dispute resolved'
    ELSE 'Statement update'
  END;

  n_body := CASE NEW.action
    WHEN 'ISSUE' THEN 'Your monthly statement is ready for review.'
    WHEN 'ACCEPT' THEN 'Partner reviewed and signed their monthly statement.'
    WHEN 'DISPUTE' THEN 'Partner submitted a dispute on this statement.'
    WHEN 'RESOLVE' THEN 'The dispute on this statement has been resolved.'
    ELSE 'A statement event has occurred.'
  END;

  INSERT INTO notifications(recipient_user_id,category,priority,title,body,deep_link,source_entity_type,source_entity_id)
  SELECT u.id,'STATEMENT',CASE WHEN NEW.action = 'DISPUTE' THEN 'HIGH'::notification_priority ELSE 'NORMAL'::notification_priority END,
    n_title, n_body,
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

-- Upgrade dispute event notifications: clean English titles, clean priorities, no trailing colons
CREATE OR REPLACE FUNCTION notify_dispute_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d disputes%ROWTYPE; actor_role TEXT; to_platform BOOLEAN;
DECLARE n_title TEXT; n_body TEXT; n_priority notification_priority;
BEGIN
  SELECT * INTO d FROM disputes WHERE id=NEW.dispute_id;
  SELECT role INTO actor_role FROM "user" WHERE id=NEW.actor_id;
  to_platform := CASE WHEN NEW.action IN ('OPEN','REOPEN') THEN actor_role IN ('PARTNER_ADMIN','PARTNER_STAFF')
    ELSE NEW.action IN ('RESPOND','ASSIGN','ESCALATE') END;

  n_title := CASE NEW.action
    WHEN 'OPEN' THEN 'New dispute opened'
    WHEN 'REQUEST_PARTNER' THEN 'More information needed for dispute'
    WHEN 'RESOLVE' THEN 'Dispute resolved'
    WHEN 'REJECT' THEN 'Dispute rejected'
    WHEN 'RESPOND' THEN 'Partner replied to dispute'
    WHEN 'REVIEW' THEN 'Dispute under review'
    WHEN 'REOPEN' THEN 'Dispute reopened'
    WHEN 'ASSIGN' THEN 'Dispute assigned'
    WHEN 'ESCALATE' THEN 'Dispute escalation requested'
    WHEN 'LINK_CORRECTION' THEN 'Dispute correction linked'
    ELSE 'Dispute update'
  END;

  n_priority := CASE NEW.action
    WHEN 'OPEN' THEN 'HIGH'::notification_priority
    WHEN 'REQUEST_PARTNER' THEN 'HIGH'::notification_priority
    WHEN 'REJECT' THEN 'HIGH'::notification_priority
    WHEN 'REOPEN' THEN 'HIGH'::notification_priority
    ELSE 'NORMAL'::notification_priority
  END;

  IF NEW.note IS NOT NULL AND trim(NEW.note) <> '' THEN
    n_body := left(d.subject || ': ' || trim(NEW.note), 1000);
  ELSE
    n_body := left(d.subject, 1000);
  END IF;

  INSERT INTO notifications(recipient_user_id,category,priority,title,body,deep_link,source_entity_type,source_entity_id)
  SELECT u.id,'DISPUTE',n_priority,n_title,n_body,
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
  EXECUTE format('ALTER FUNCTION %I.notify_statement_event() SET search_path = %I, pg_catalog',s,s);
  EXECUTE format('ALTER FUNCTION %I.notify_dispute_event() SET search_path = %I, pg_catalog',s,s);
END $$;

-- Clean existing notifications with trailing colons
UPDATE notifications
SET body = regexp_replace(body, ':\s*$', '')
WHERE body ~ ':\s*$';

-- Normalize historical statement titles in database
UPDATE notifications
SET title = 'New monthly statement ready', body = 'Your monthly statement is ready for review.', priority = 'NORMAL'
WHERE title IN ('Statement issue', 'Statement ISSUE');

UPDATE notifications
SET title = 'Statement accepted by partner', priority = 'NORMAL'
WHERE title IN ('Statement accept', 'Statement ACCEPT');

UPDATE notifications
SET title = 'Statement dispute submitted'
WHERE title IN ('Statement dispute', 'Statement DISPUTE');

UPDATE notifications
SET title = 'Statement dispute resolved', priority = 'NORMAL'
WHERE title IN ('Statement resolve', 'Statement RESOLVE');

-- Clean routine wallet priorities from HIGH to NORMAL
UPDATE notifications
SET priority = 'NORMAL'
WHERE category = 'WALLET' AND (
  title LIKE '%Commercial Credit%'
  OR title LIKE '%Money added%'
  OR title LIKE '%approved & credited%'
  OR title LIKE '%payout completed%'
  OR title LIKE '%verified%'
);

COMMIT;
