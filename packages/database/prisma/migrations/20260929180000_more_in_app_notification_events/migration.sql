CREATE FUNCTION "notify_partner_transfer"() RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO "notifications" ("recipient_user_id", "category", "priority", "title", "body", "deep_link", "source_entity_type", "source_entity_id")
  SELECT u."id", 'FINANCE', 'NORMAL', CASE WHEN NEW."kind" = 'PAYMENT' THEN 'Partner payment recorded' ELSE 'Partner payout recorded' END,
    NEW."amount"::TEXT || ' ' || NEW."currency_code" || ' was recorded on your company account.',
    '/partner/finance', 'PARTNER_MONEY_TRANSFER', NEW."id"
  FROM "user" u LEFT JOIN "notification_preferences" p ON p."user_id" = u."id" AND p."category" = 'FINANCE'
  WHERE u."role" = 'PARTNER_ADMIN' AND u."partner_company_id" = NEW."partner_company_id"
    AND u."id" <> NEW."recorded_by_user_id" AND COALESCE(p."enabled", true)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
ALTER FUNCTION "notify_partner_transfer"() SET search_path FROM CURRENT;
CREATE TRIGGER "partner_transfer_notification" AFTER INSERT ON "partner_money_transfers"
  FOR EACH ROW EXECUTE FUNCTION "notify_partner_transfer"();

CREATE FUNCTION "notify_booking_exception"() RETURNS TRIGGER AS $$
DECLARE partner_id UUID; booking_reference TEXT; recipient_role TEXT; notification_title TEXT; action_actor UUID;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."status" <> 'PENDING' OR NEW."status" = 'PENDING' THEN RETURN NEW; END IF;
  END IF;
  SELECT "partner_company_id", "official_reference" INTO partner_id, booking_reference FROM "bookings" WHERE "id" = NEW."booking_id";
  recipient_role := CASE WHEN TG_OP = 'INSERT' THEN 'PLATFORM_ADMIN' ELSE 'PARTNER_ADMIN' END;
  action_actor := CASE WHEN TG_OP = 'INSERT' THEN NEW."requested_by_id" ELSE NEW."decided_by_id" END;
  notification_title := CASE WHEN TG_OP = 'INSERT' THEN 'Booking exception requested' ELSE 'Booking exception decided' END;
  INSERT INTO "notifications" ("recipient_user_id", "category", "priority", "title", "body", "deep_link", "source_entity_type", "source_entity_id")
  SELECT u."id", 'EXCEPTION', 'HIGH', notification_title,
    COALESCE(booking_reference, 'A booking') || ' has a ' || lower(NEW."kind"::TEXT) || ' update.',
    CASE WHEN recipient_role = 'PLATFORM_ADMIN' THEN '/bookings' ELSE '/partner/bookings' END,
    CASE WHEN TG_OP = 'INSERT' THEN 'EXCEPTION_REQUEST' ELSE 'EXCEPTION_DECISION' END, NEW."id"
  FROM "user" u LEFT JOIN "notification_preferences" p ON p."user_id" = u."id" AND p."category" = 'EXCEPTION'
  WHERE u."role" = recipient_role AND u."id" <> action_actor
    AND (recipient_role = 'PLATFORM_ADMIN' OR u."partner_company_id" = partner_id)
    AND COALESCE(p."enabled", true)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
ALTER FUNCTION "notify_booking_exception"() SET search_path FROM CURRENT;
CREATE TRIGGER "booking_exception_request_notification" AFTER INSERT ON "booking_exception_cases"
  FOR EACH ROW EXECUTE FUNCTION "notify_booking_exception"();
CREATE TRIGGER "booking_exception_decision_notification" AFTER UPDATE OF "status" ON "booking_exception_cases"
  FOR EACH ROW EXECUTE FUNCTION "notify_booking_exception"();

CREATE FUNCTION "notify_hotel_suggestion"() RETURNS TRIGGER AS $$
DECLARE recipient_role TEXT; action_actor UUID;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."status" <> 'PENDING' OR NEW."status" = 'PENDING' THEN RETURN NEW; END IF;
  END IF;
  recipient_role := CASE WHEN TG_OP = 'INSERT' THEN 'PLATFORM_ADMIN' ELSE 'PARTNER_ADMIN' END;
  action_actor := CASE WHEN TG_OP = 'INSERT' THEN NEW."created_by_user_id" ELSE NEW."resolved_by_user_id" END;
  INSERT INTO "notifications" ("recipient_user_id", "category", "priority", "title", "body", "deep_link", "source_entity_type", "source_entity_id")
  SELECT u."id", 'HOTEL', 'NORMAL', CASE WHEN TG_OP = 'INSERT' THEN 'Hotel suggestion submitted' ELSE 'Hotel suggestion resolved' END,
    NEW."name" || ' has a new suggestion update.',
    CASE WHEN recipient_role = 'PLATFORM_ADMIN' THEN '/hotels' ELSE '/partner/bookings' END,
    CASE WHEN TG_OP = 'INSERT' THEN 'HOTEL_SUGGESTION' ELSE 'HOTEL_RESOLUTION' END, NEW."id"
  FROM "user" u LEFT JOIN "notification_preferences" p ON p."user_id" = u."id" AND p."category" = 'HOTEL'
  WHERE u."role" = recipient_role AND u."id" <> action_actor
    AND (recipient_role = 'PLATFORM_ADMIN' OR u."partner_company_id" = NEW."partner_company_id")
    AND COALESCE(p."enabled", true)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
ALTER FUNCTION "notify_hotel_suggestion"() SET search_path FROM CURRENT;
CREATE TRIGGER "hotel_suggestion_created_notification" AFTER INSERT ON "hotel_suggestions"
  FOR EACH ROW EXECUTE FUNCTION "notify_hotel_suggestion"();
CREATE TRIGGER "hotel_suggestion_resolved_notification" AFTER UPDATE OF "status" ON "hotel_suggestions"
  FOR EACH ROW EXECUTE FUNCTION "notify_hotel_suggestion"();

CREATE FUNCTION "notify_shared_message"() RETURNS TRIGGER AS $$
DECLARE partner_id UUID; sender_role TEXT; recipient_role TEXT; target_path TEXT;
BEGIN
  IF NEW."visibility" <> 'SHARED' THEN RETURN NEW; END IF;
  SELECT "role" INTO sender_role FROM "user" WHERE "id" = NEW."created_by_user_id";
  IF NEW."booking_id" IS NOT NULL THEN
    SELECT "partner_company_id" INTO partner_id FROM "bookings" WHERE "id" = NEW."booking_id";
    target_path := CASE WHEN sender_role = 'PARTNER_ADMIN' THEN '/bookings' ELSE '/partner/bookings' END;
  ELSE
    SELECT "partner_company_id" INTO partner_id FROM "partner_statements" WHERE "id" = NEW."statement_id";
    target_path := CASE WHEN sender_role = 'PARTNER_ADMIN' THEN '/statements' ELSE '/partner/statements' END;
  END IF;
  recipient_role := CASE WHEN sender_role = 'PARTNER_ADMIN' THEN 'PLATFORM_ADMIN' ELSE 'PARTNER_ADMIN' END;
  INSERT INTO "notifications" ("recipient_user_id", "category", "priority", "title", "body", "deep_link", "source_entity_type", "source_entity_id")
  SELECT u."id", 'MESSAGE', 'NORMAL', 'New shared message', 'A business record has a new shared message.',
    target_path, 'BUSINESS_MESSAGE', NEW."id"
  FROM "user" u LEFT JOIN "notification_preferences" p ON p."user_id" = u."id" AND p."category" = 'MESSAGE'
  WHERE u."role" = recipient_role AND u."id" <> NEW."created_by_user_id"
    AND (recipient_role = 'PLATFORM_ADMIN' OR u."partner_company_id" = partner_id)
    AND COALESCE(p."enabled", true)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
ALTER FUNCTION "notify_shared_message"() SET search_path FROM CURRENT;
CREATE TRIGGER "shared_message_notification" AFTER INSERT ON "business_messages"
  FOR EACH ROW EXECUTE FUNCTION "notify_shared_message"();

CREATE FUNCTION "notify_financial_review"() RETURNS TRIGGER AS $$
DECLARE booking_reference TEXT;
BEGIN
  IF NEW."status" <> 'PENDING' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."status" = 'PENDING' THEN RETURN NEW; END IF;
  END IF;
  SELECT "official_reference" INTO booking_reference FROM "bookings" WHERE "id" = NEW."booking_id";
  INSERT INTO "notifications" ("recipient_user_id", "category", "priority", "title", "body", "deep_link", "source_entity_type", "source_entity_id")
  SELECT u."id", 'FINANCE', 'HIGH', 'Financial review required',
    COALESCE(booking_reference, 'A booking') || ' has a financial discrepancy to review.',
    '/finance', 'BOOKING_FINANCIAL_REVIEW', NEW."booking_id"
  FROM "user" u LEFT JOIN "notification_preferences" p ON p."user_id" = u."id" AND p."category" = 'FINANCE'
  WHERE u."role" = 'PLATFORM_ADMIN' AND COALESCE(p."enabled", true)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
ALTER FUNCTION "notify_financial_review"() SET search_path FROM CURRENT;
CREATE TRIGGER "financial_review_created_notification" AFTER INSERT ON "booking_financial_reviews"
  FOR EACH ROW EXECUTE FUNCTION "notify_financial_review"();
CREATE TRIGGER "financial_review_reopened_notification" AFTER UPDATE OF "status" ON "booking_financial_reviews"
  FOR EACH ROW EXECUTE FUNCTION "notify_financial_review"();
