-- Update classify_notification_access to preserve wallet.approve for wallet review notifications
CREATE OR REPLACE FUNCTION classify_notification_access() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE src TEXT := lower(NEW.source_entity_type); link TEXT := regexp_replace(NEW.deep_link,'^/partner/','/'); target UUID; actor_role TEXT; scope TEXT;
BEGIN
 IF src IN ('wallet_topup_submit', 'wallet_topup_withdraw', 'wallet_payout_request', 'wallet_deposit_review') OR NEW.required_permission = 'wallet.approve' THEN
  NEW.required_permission := 'wallet.approve';
 ELSE
  NEW.required_permission := CASE WHEN link LIKE '/approvals%' THEN 'approvals.view' WHEN link LIKE '/bookings%' THEN 'bookings.view' WHEN link LIKE '/pickups%' THEN 'pickups.view' WHEN link LIKE '/statements%' THEN 'statements.view' WHEN link LIKE '/finance%' THEN 'finance.view' WHEN link LIKE '/wallet%' THEN 'wallet.view' WHEN link LIKE '/disputes%' THEN 'disputes.view' WHEN link LIKE '/partners%' THEN 'partners.view' WHEN link LIKE '/settings%' THEN 'settings.view' ELSE 'OWNER' END;
 END IF;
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
DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=current_schema() AND p.proname = 'classify_notification_access'
 LOOP EXECUTE format('ALTER FUNCTION %s SET search_path TO %I, pg_catalog',f.oid::regprocedure,current_schema()); END LOOP;
END $$;

-- Remediate existing retained wallet review notifications if any had wrong permissions
UPDATE "notifications"
SET "required_permission" = 'wallet.approve'
WHERE "source_entity_type" IN ('wallet_topup_submit', 'wallet_topup_withdraw', 'wallet_payout_request', 'wallet_deposit_review')
  AND "required_permission" != 'wallet.approve';
