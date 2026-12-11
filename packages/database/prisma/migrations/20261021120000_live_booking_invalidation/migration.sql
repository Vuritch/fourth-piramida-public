-- Live booking invalidation is deliberately generic: a committed row change
-- emits only routing metadata. The protected list/summary/detail endpoints
-- remain the source of truth for data and permissions.

CREATE OR REPLACE FUNCTION "booking_live_publish"(
  hint_kind TEXT,
  table_schema TEXT,
  partner_company UUID,
  booking UUID,
  target_user UUID,
  entity UUID
) RETURNS VOID AS $$
BEGIN
  PERFORM pg_notify('fourth_piramida_bookings', jsonb_strip_nulls(jsonb_build_object(
    'v', 1,
    'schema', table_schema,
    'kind', hint_kind,
    'partnerCompanyId', partner_company,
    'bookingId', booking,
    'userId', target_user,
    'entityId', entity
  ))::text);
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;

CREATE OR REPLACE FUNCTION "booking_live_booking_row"() RETURNS TRIGGER AS $$
DECLARE
  old_company UUID;
  new_company UUID;
  old_booking UUID;
  new_booking UUID;
BEGIN
  IF TG_OP = 'UPDATE' AND
     (to_jsonb(NEW) - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
    RETURN NEW;
  END IF;

  old_company := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN OLD.partner_company_id END;
  new_company := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN NEW.partner_company_id END;
  old_booking := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN OLD.id END;
  new_booking := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN NEW.id END;

  IF old_company IS NOT NULL AND (new_company IS NULL OR old_company IS DISTINCT FROM new_company) THEN
    PERFORM "booking_live_publish"('booking', TG_TABLE_SCHEMA, old_company, old_booking, NULL, NULL);
  END IF;
  IF new_company IS NOT NULL THEN
    PERFORM "booking_live_publish"('booking', TG_TABLE_SCHEMA, new_company, new_booking, NULL, NULL);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;

-- Cascades remove assignment rows before the parent AFTER trigger can resolve
-- them. Capture the removed assignees while the parent row still exists.
CREATE OR REPLACE FUNCTION "booking_live_booking_before_delete"() RETURNS TRIGGER AS $$
DECLARE
  target_user UUID;
BEGIN
  FOR target_user IN
    EXECUTE format('SELECT user_id FROM %I.booking_staff_assignments WHERE booking_id = $1', TG_TABLE_SCHEMA)
    USING OLD.id
  LOOP
    PERFORM "booking_live_publish"('assignment', TG_TABLE_SCHEMA, OLD.partner_company_id, OLD.id, target_user, NULL);
  END LOOP;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;

CREATE OR REPLACE FUNCTION "booking_live_related_row"() RETURNS TRIGGER AS $$
DECLARE
  changed_booking UUID;
  changed_company UUID;
BEGIN
  IF TG_OP = 'UPDATE' AND
     (to_jsonb(NEW) - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
    RETURN NEW;
  END IF;

  changed_booking := CASE WHEN TG_OP = 'DELETE' THEN OLD.booking_id ELSE NEW.booking_id END;
  IF changed_booking IS NULL THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  EXECUTE format('SELECT partner_company_id FROM %I.bookings WHERE id = $1', TG_TABLE_SCHEMA)
    INTO changed_company USING changed_booking;
  IF changed_company IS NOT NULL THEN
    PERFORM "booking_live_publish"('booking', TG_TABLE_SCHEMA, changed_company, changed_booking, NULL, NULL);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;

-- Conversions have no booking_id; resolve it through their collection. The
-- collection's booking remains the routing scope for the conversion values.
CREATE OR REPLACE FUNCTION "booking_live_collection_conversion_row"() RETURNS TRIGGER AS $$
DECLARE
  changed_collection UUID;
  changed_booking UUID;
  changed_company UUID;
BEGIN
  IF TG_OP = 'UPDATE' AND
     (to_jsonb(NEW)) IS NOT DISTINCT FROM (to_jsonb(OLD)) THEN
    RETURN NEW;
  END IF;
  changed_collection := CASE WHEN TG_OP = 'DELETE' THEN OLD.collection_id ELSE NEW.collection_id END;

  EXECUTE format(
    'SELECT c.booking_id, b.partner_company_id FROM %I.booking_customer_collections c JOIN %I.bookings b ON b.id = c.booking_id WHERE c.id = $1',
    TG_TABLE_SCHEMA, TG_TABLE_SCHEMA)
    INTO changed_booking, changed_company USING changed_collection;
  IF changed_company IS NOT NULL THEN
    PERFORM "booking_live_publish"('booking', TG_TABLE_SCHEMA, changed_company, changed_booking, NULL, NULL);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;

CREATE OR REPLACE FUNCTION "booking_live_assignment_row"() RETURNS TRIGGER AS $$
DECLARE
  changed_booking UUID;
  changed_company UUID;
  old_user UUID;
  new_user UUID;
BEGIN
  IF TG_OP = 'UPDATE' AND
     (to_jsonb(NEW)) IS NOT DISTINCT FROM (to_jsonb(OLD)) THEN
    RETURN NEW;
  END IF;
  changed_booking := CASE WHEN TG_OP = 'DELETE' THEN OLD.booking_id ELSE NEW.booking_id END;
  old_user := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN OLD.user_id END;
  new_user := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN NEW.user_id END;

  EXECUTE format('SELECT partner_company_id FROM %I.bookings WHERE id = $1', TG_TABLE_SCHEMA)
    INTO changed_company USING changed_booking;
  IF changed_company IS NOT NULL THEN
    PERFORM "booking_live_publish"('booking', TG_TABLE_SCHEMA, changed_company, changed_booking, NULL, NULL);
    IF old_user IS NOT NULL THEN
      PERFORM "booking_live_publish"('assignment', TG_TABLE_SCHEMA, changed_company, changed_booking, old_user, NULL);
    END IF;
    IF new_user IS NOT NULL AND new_user IS DISTINCT FROM old_user THEN
      PERFORM "booking_live_publish"('assignment', TG_TABLE_SCHEMA, changed_company, changed_booking, new_user, NULL);
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;

CREATE OR REPLACE FUNCTION "booking_live_company_row"() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.legal_name IS DISTINCT FROM OLD.legal_name OR
     NEW.display_name IS DISTINCT FROM OLD.display_name OR
     NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM "booking_live_publish"('company', TG_TABLE_SCHEMA, NEW.id, NULL, NULL, NEW.id);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;

CREATE OR REPLACE FUNCTION "booking_live_product_row"() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.name IS DISTINCT FROM OLD.name THEN
    PERFORM "booking_live_publish"('product', TG_TABLE_SCHEMA, NULL, NULL, NULL, NEW.id);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;

CREATE OR REPLACE FUNCTION "booking_live_tag_row"() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.label IS DISTINCT FROM OLD.label OR NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    PERFORM "booking_live_publish"('tag', TG_TABLE_SCHEMA, NULL, NULL, NULL, NEW.id);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;

CREATE OR REPLACE FUNCTION "booking_live_user_row"() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role OR
     NEW.partner_company_id IS DISTINCT FROM OLD.partner_company_id OR
     NEW.access_role_id IS DISTINCT FROM OLD.access_role_id OR
     NEW.suspended_at IS DISTINCT FROM OLD.suspended_at OR
     NEW.access_expires_at IS DISTINCT FROM OLD.access_expires_at THEN
    PERFORM "booking_live_publish"('user', TG_TABLE_SCHEMA, NULL, NULL, NEW.id, NULL);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;

CREATE OR REPLACE FUNCTION "booking_live_access_role_row"() RETURNS TRIGGER AS $$
DECLARE
  target_user UUID;
BEGIN
  IF NEW.permissions IS NOT DISTINCT FROM OLD.permissions AND
     NEW.booking_scope IS NOT DISTINCT FROM OLD.booking_scope AND
     NEW.archived_at IS NOT DISTINCT FROM OLD.archived_at AND
     NEW.partner_company_id IS NOT DISTINCT FROM OLD.partner_company_id THEN
    RETURN NEW;
  END IF;
  FOR target_user IN
    EXECUTE format('SELECT id FROM %I."user" WHERE access_role_id = $1', TG_TABLE_SCHEMA)
    USING NEW.id
  LOOP
    PERFORM "booking_live_publish"('user', TG_TABLE_SCHEMA, NULL, NULL, target_user, NULL);
  END LOOP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;

DROP TRIGGER IF EXISTS "booking_live_before_delete" ON "bookings";
CREATE TRIGGER "booking_live_before_delete" BEFORE DELETE ON "bookings"
  FOR EACH ROW EXECUTE FUNCTION "booking_live_booking_before_delete"();
DROP TRIGGER IF EXISTS "booking_live_row" ON "bookings";
CREATE TRIGGER "booking_live_row" AFTER INSERT OR UPDATE OR DELETE ON "bookings"
  FOR EACH ROW EXECUTE FUNCTION "booking_live_booking_row"();

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'booking_financial_reviews',
    'booking_exception_cases',
    'booking_commercial_snapshots',
    'booking_commercial_revisions',
    'booking_readiness_work',
    'booking_requirement_waivers',
    'booking_documents',
    'booking_amendments',
    'booking_lifecycle_events',
    'booking_admin_correction_events',
    'booking_pickup_assignment_events',
    'booking_customer_collections',
    'booking_wallet_funding'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS booking_live_row ON %I.%I', current_schema(), table_name);
    EXECUTE format('CREATE TRIGGER booking_live_row AFTER INSERT OR UPDATE OR DELETE ON %I.%I FOR EACH ROW EXECUTE FUNCTION booking_live_related_row()', current_schema(), table_name);
  END LOOP;
END;
$$;

DROP TRIGGER IF EXISTS "booking_live_row" ON "booking_customer_collection_conversions";
CREATE TRIGGER "booking_live_row" AFTER INSERT OR UPDATE OR DELETE ON "booking_customer_collection_conversions"
  FOR EACH ROW EXECUTE FUNCTION "booking_live_collection_conversion_row"();

DROP TRIGGER IF EXISTS "booking_live_assignment" ON "booking_staff_assignments";
CREATE TRIGGER "booking_live_assignment" AFTER INSERT OR UPDATE OR DELETE ON "booking_staff_assignments"
  FOR EACH ROW EXECUTE FUNCTION "booking_live_assignment_row"();

DROP TRIGGER IF EXISTS "booking_live_company" ON "partner_companies";
CREATE TRIGGER "booking_live_company" AFTER UPDATE OF legal_name, display_name, status ON "partner_companies"
  FOR EACH ROW EXECUTE FUNCTION "booking_live_company_row"();

DROP TRIGGER IF EXISTS "booking_live_product" ON "products";
CREATE TRIGGER "booking_live_product" AFTER UPDATE OF name ON "products"
  FOR EACH ROW EXECUTE FUNCTION "booking_live_product_row"();

DROP TRIGGER IF EXISTS "booking_live_tag" ON "booking_tags";
CREATE TRIGGER "booking_live_tag" AFTER UPDATE OF label, is_active ON "booking_tags"
  FOR EACH ROW EXECUTE FUNCTION "booking_live_tag_row"();

DROP TRIGGER IF EXISTS "booking_live_user" ON "user";
CREATE TRIGGER "booking_live_user" AFTER UPDATE OF role, partner_company_id, access_role_id, suspended_at, access_expires_at ON "user"
  FOR EACH ROW EXECUTE FUNCTION "booking_live_user_row"();

DROP TRIGGER IF EXISTS "booking_live_access_role" ON "access_roles";
CREATE TRIGGER "booking_live_access_role" AFTER UPDATE OF permissions, booking_scope, archived_at, partner_company_id ON "access_roles"
  FOR EACH ROW EXECUTE FUNCTION "booking_live_access_role_row"();

