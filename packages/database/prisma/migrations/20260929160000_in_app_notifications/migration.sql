CREATE TYPE "notification_priority" AS ENUM ('LOW', 'NORMAL', 'HIGH');

CREATE TABLE "notifications" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "recipient_user_id" UUID NOT NULL,
  "category" VARCHAR(40) NOT NULL,
  "priority" "notification_priority" NOT NULL DEFAULT 'NORMAL',
  "title" VARCHAR(200) NOT NULL,
  "body" VARCHAR(1000) NOT NULL,
  "deep_link" VARCHAR(500) NOT NULL,
  "source_entity_type" VARCHAR(60) NOT NULL,
  "source_entity_id" UUID NOT NULL,
  "read_at" TIMESTAMPTZ(3),
  "archived_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notifications_recipient_source_entity_type_source_entity_id_category_key" UNIQUE ("recipient_user_id", "source_entity_type", "source_entity_id", "category"),
  CONSTRAINT "notifications_recipient_user_id_fkey" FOREIGN KEY ("recipient_user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "notifications_deep_link_check" CHECK ("deep_link" LIKE '/%' AND "deep_link" NOT LIKE '//%')
);
CREATE INDEX "notifications_recipient_user_id_archived_at_read_at_created_at_idx" ON "notifications"("recipient_user_id", "archived_at", "read_at", "created_at");

CREATE TABLE "notification_preferences" (
  "user_id" UUID NOT NULL,
  "category" VARCHAR(40) NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id", "category"),
  CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE FUNCTION "notify_booking_lifecycle"() RETURNS TRIGGER AS $$
DECLARE
  booking_row RECORD;
  recipient_role TEXT;
  target_path TEXT;
  message_title TEXT;
BEGIN
  IF NEW."to_status" NOT IN ('SUBMITTED', 'RESUBMITTED', 'CHANGES_REQUESTED', 'REJECTED', 'CONFIRMED') THEN
    RETURN NEW;
  END IF;
  SELECT "partner_company_id", "official_reference" INTO booking_row FROM "bookings" WHERE "id" = NEW."booking_id";
  recipient_role := CASE WHEN NEW."to_status" IN ('SUBMITTED', 'RESUBMITTED') THEN 'PLATFORM_ADMIN' ELSE 'PARTNER_ADMIN' END;
  target_path := CASE WHEN recipient_role = 'PLATFORM_ADMIN' THEN '/approvals' ELSE '/partner/bookings' END;
  message_title := CASE NEW."to_status"
    WHEN 'SUBMITTED' THEN 'Booking submitted'
    WHEN 'RESUBMITTED' THEN 'Booking resubmitted'
    WHEN 'CHANGES_REQUESTED' THEN 'Booking changes requested'
    WHEN 'REJECTED' THEN 'Booking rejected'
    ELSE 'Booking confirmed' END;
  INSERT INTO "notifications" ("recipient_user_id", "category", "priority", "title", "body", "deep_link", "source_entity_type", "source_entity_id")
  SELECT u."id", 'BOOKING', CASE WHEN NEW."to_status" IN ('CHANGES_REQUESTED', 'REJECTED') THEN 'HIGH'::"notification_priority" ELSE 'NORMAL'::"notification_priority" END,
    message_title, COALESCE(booking_row."official_reference", 'A booking') || ' requires your attention.',
    target_path, 'BOOKING_LIFECYCLE_EVENT', NEW."id"
  FROM "user" u LEFT JOIN "notification_preferences" p ON p."user_id" = u."id" AND p."category" = 'BOOKING'
  WHERE u."role" = recipient_role AND u."id" <> NEW."actor_id"
    AND (recipient_role = 'PLATFORM_ADMIN' OR u."partner_company_id" = booking_row."partner_company_id")
    AND COALESCE(p."enabled", true)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "booking_lifecycle_notification" AFTER INSERT ON "booking_lifecycle_events"
  FOR EACH ROW EXECUTE FUNCTION "notify_booking_lifecycle"();

CREATE FUNCTION "notify_pickup_assignment"() RETURNS TRIGGER AS $$
DECLARE partner_id UUID; booking_reference TEXT;
BEGIN
  SELECT "partner_company_id", "official_reference" INTO partner_id, booking_reference FROM "bookings" WHERE "id" = NEW."booking_id";
  INSERT INTO "notifications" ("recipient_user_id", "category", "priority", "title", "body", "deep_link", "source_entity_type", "source_entity_id")
  SELECT u."id", 'PICKUP', 'NORMAL', 'Pickup assignment updated',
    COALESCE(booking_reference, 'A booking') || ' has updated pickup details.', '/partner/bookings',
    'PICKUP_ASSIGNMENT_EVENT', NEW."id"
  FROM "user" u LEFT JOIN "notification_preferences" p ON p."user_id" = u."id" AND p."category" = 'PICKUP'
  WHERE u."role" = 'PARTNER_ADMIN' AND u."partner_company_id" = partner_id
    AND u."id" <> NEW."actor_id" AND COALESCE(p."enabled", true)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "pickup_assignment_notification" AFTER INSERT ON "booking_pickup_assignment_events"
  FOR EACH ROW EXECUTE FUNCTION "notify_pickup_assignment"();

CREATE FUNCTION "notify_statement_event"() RETURNS TRIGGER AS $$
DECLARE partner_id UUID; recipient_role TEXT; target_path TEXT;
BEGIN
  IF NEW."action" NOT IN ('ISSUE', 'DISPUTE', 'RESOLVE', 'ACCEPT') THEN RETURN NEW; END IF;
  SELECT "partner_company_id" INTO partner_id FROM "partner_statements" WHERE "id" = NEW."statement_id";
  recipient_role := CASE WHEN NEW."action" IN ('ISSUE', 'RESOLVE') THEN 'PARTNER_ADMIN' ELSE 'PLATFORM_ADMIN' END;
  target_path := CASE WHEN recipient_role = 'PARTNER_ADMIN' THEN '/partner/statements' ELSE '/statements' END;
  INSERT INTO "notifications" ("recipient_user_id", "category", "priority", "title", "body", "deep_link", "source_entity_type", "source_entity_id")
  SELECT u."id", 'STATEMENT', CASE WHEN NEW."action" = 'DISPUTE' THEN 'HIGH'::"notification_priority" ELSE 'NORMAL'::"notification_priority" END,
    'Statement ' || lower(NEW."action"), 'A Partner statement has a new review action.', target_path,
    'STATEMENT_EVENT', NEW."id"
  FROM "user" u LEFT JOIN "notification_preferences" p ON p."user_id" = u."id" AND p."category" = 'STATEMENT'
  WHERE u."role" = recipient_role AND u."id" <> NEW."actor_id"
    AND (recipient_role = 'PLATFORM_ADMIN' OR u."partner_company_id" = partner_id)
    AND COALESCE(p."enabled", true)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "statement_review_notification" AFTER INSERT ON "partner_statement_events"
  FOR EACH ROW EXECUTE FUNCTION "notify_statement_event"();
