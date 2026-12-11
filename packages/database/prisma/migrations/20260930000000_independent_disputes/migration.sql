CREATE TYPE "dispute_target_type" AS ENUM ('BOOKING', 'COLLECTION', 'PAYMENT', 'PAYOUT', 'ADJUSTMENT', 'STATEMENT', 'STATEMENT_LINE');
CREATE TYPE "dispute_status" AS ENUM ('OPEN', 'UNDER_REVIEW', 'WAITING_FOR_PARTNER', 'RESOLVED', 'REJECTED');
CREATE TABLE "disputes" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "partner_company_id" UUID NOT NULL,
  "target_type" "dispute_target_type" NOT NULL,
  "target_id" UUID NOT NULL,
  "subject" VARCHAR(200) NOT NULL,
  "reason" VARCHAR(2000) NOT NULL,
  "status" "dispute_status" NOT NULL DEFAULT 'OPEN',
  "opened_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "disputes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "disputes_subject_check" CHECK (length(trim("subject")) BETWEEN 3 AND 200),
  CONSTRAINT "disputes_reason_check" CHECK (length(trim("reason")) BETWEEN 10 AND 2000),
  CONSTRAINT "disputes_partner_company_id_fkey" FOREIGN KEY ("partner_company_id") REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "disputes_opened_by_user_id_fkey" FOREIGN KEY ("opened_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "disputes_partner_company_id_status_created_at_idx" ON "disputes"("partner_company_id", "status", "created_at");
CREATE INDEX "disputes_target_type_target_id_idx" ON "disputes"("target_type", "target_id");
CREATE TABLE "dispute_events" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "dispute_id" UUID NOT NULL,
  "action" VARCHAR(40) NOT NULL,
  "from_status" "dispute_status",
  "to_status" "dispute_status" NOT NULL,
  "note" VARCHAR(2000),
  "actor_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dispute_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dispute_events_dispute_id_fkey" FOREIGN KEY ("dispute_id") REFERENCES "disputes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "dispute_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "dispute_events_dispute_id_created_at_idx" ON "dispute_events"("dispute_id", "created_at");
CREATE TABLE "dispute_attachments" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "dispute_id" UUID NOT NULL,
  "visibility" "business_message_visibility" NOT NULL,
  "original_file_name" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(80) NOT NULL,
  "byte_size" INTEGER NOT NULL,
  "storage_key" VARCHAR(100) NOT NULL,
  "uploaded_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dispute_attachments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dispute_attachments_storage_key_key" UNIQUE ("storage_key"),
  CONSTRAINT "dispute_attachments_size_check" CHECK ("byte_size" BETWEEN 1 AND 5242880),
  CONSTRAINT "dispute_attachments_dispute_id_fkey" FOREIGN KEY ("dispute_id") REFERENCES "disputes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "dispute_attachments_uploaded_by_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "dispute_attachments_dispute_id_created_at_idx" ON "dispute_attachments"("dispute_id", "created_at");

ALTER TABLE "business_messages" ADD COLUMN "dispute_id" UUID;
ALTER TABLE "business_messages" DROP CONSTRAINT "business_messages_one_target_check";
ALTER TABLE "business_messages" ADD CONSTRAINT "business_messages_one_target_check" CHECK (num_nonnulls("booking_id", "statement_id", "dispute_id") = 1);
ALTER TABLE "business_messages" ADD CONSTRAINT "business_messages_dispute_id_fkey" FOREIGN KEY ("dispute_id") REFERENCES "disputes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "business_messages_dispute_id_created_at_idx" ON "business_messages"("dispute_id", "created_at");

CREATE FUNCTION "protect_disputes"() RETURNS TRIGGER AS $$
BEGIN
  IF (to_jsonb(NEW) - 'status' - 'updated_at') = (to_jsonb(OLD) - 'status' - 'updated_at') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Dispute identity and opening reason are immutable.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "disputes_identity_guard" BEFORE UPDATE ON "disputes" FOR EACH ROW EXECUTE FUNCTION "protect_disputes"();
CREATE FUNCTION "protect_dispute_evidence"() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Dispute audit evidence is immutable.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "dispute_events_immutable_guard" BEFORE UPDATE OR DELETE ON "dispute_events" FOR EACH ROW EXECUTE FUNCTION "protect_dispute_evidence"();
CREATE TRIGGER "dispute_attachments_immutable_guard" BEFORE UPDATE OR DELETE ON "dispute_attachments" FOR EACH ROW EXECUTE FUNCTION "protect_dispute_evidence"();

CREATE FUNCTION "notify_dispute_opened"() RETURNS TRIGGER AS $$
DECLARE opener_role TEXT; recipient_role TEXT;
BEGIN
  SELECT "role" INTO opener_role FROM "user" WHERE "id" = NEW."opened_by_user_id";
  recipient_role := CASE WHEN opener_role = 'PARTNER_ADMIN' THEN 'PLATFORM_ADMIN' ELSE 'PARTNER_ADMIN' END;
  INSERT INTO "notifications" ("recipient_user_id", "category", "priority", "title", "body", "deep_link", "source_entity_type", "source_entity_id")
  SELECT u."id", 'DISPUTE', 'HIGH', 'New dispute opened', NEW."subject",
    CASE WHEN recipient_role = 'PLATFORM_ADMIN' THEN '/disputes' ELSE '/partner/disputes' END,
    'DISPUTE', NEW."id"
  FROM "user" u LEFT JOIN "notification_preferences" p ON p."user_id" = u."id" AND p."category" = 'DISPUTE'
  WHERE u."role" = recipient_role AND u."id" <> NEW."opened_by_user_id"
    AND (recipient_role = 'PLATFORM_ADMIN' OR u."partner_company_id" = NEW."partner_company_id")
    AND COALESCE(p."enabled", true)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
ALTER FUNCTION "notify_dispute_opened"() SET search_path FROM CURRENT;
CREATE TRIGGER "dispute_opened_notification" AFTER INSERT ON "disputes" FOR EACH ROW EXECUTE FUNCTION "notify_dispute_opened"();

CREATE FUNCTION "notify_dispute_event"() RETURNS TRIGGER AS $$
DECLARE partner_id UUID; recipient_role TEXT; dispute_subject TEXT;
BEGIN
  IF NEW."action" NOT IN ('REQUEST_PARTNER', 'RESPOND', 'RESOLVE', 'REJECT') THEN RETURN NEW; END IF;
  SELECT "partner_company_id", "subject" INTO partner_id, dispute_subject FROM "disputes" WHERE "id" = NEW."dispute_id";
  recipient_role := CASE WHEN NEW."action" = 'RESPOND' THEN 'PLATFORM_ADMIN' ELSE 'PARTNER_ADMIN' END;
  INSERT INTO "notifications" ("recipient_user_id", "category", "priority", "title", "body", "deep_link", "source_entity_type", "source_entity_id")
  SELECT u."id", 'DISPUTE', 'HIGH', 'Dispute update', dispute_subject,
    CASE WHEN recipient_role = 'PLATFORM_ADMIN' THEN '/disputes' ELSE '/partner/disputes' END,
    'DISPUTE_EVENT', NEW."id"
  FROM "user" u LEFT JOIN "notification_preferences" p ON p."user_id" = u."id" AND p."category" = 'DISPUTE'
  WHERE u."role" = recipient_role AND u."id" <> NEW."actor_id"
    AND (recipient_role = 'PLATFORM_ADMIN' OR u."partner_company_id" = partner_id)
    AND COALESCE(p."enabled", true)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
ALTER FUNCTION "notify_dispute_event"() SET search_path FROM CURRENT;
CREATE TRIGGER "dispute_event_notification" AFTER INSERT ON "dispute_events" FOR EACH ROW EXECUTE FUNCTION "notify_dispute_event"();

CREATE OR REPLACE FUNCTION "notify_shared_message"() RETURNS TRIGGER AS $$
DECLARE
  partner_id UUID;
  sender_role TEXT;
  is_from_partner BOOLEAN;
  target_path TEXT;
BEGIN
  IF NEW."visibility" <> 'SHARED' THEN RETURN NEW; END IF;
  
  SELECT "role" INTO sender_role FROM "user" WHERE "id" = NEW."created_by_user_id";
  is_from_partner := sender_role IN ('PARTNER_ADMIN', 'PARTNER_OPERATOR');
  
  IF NEW."booking_id" IS NOT NULL THEN
    SELECT "partner_company_id" INTO partner_id FROM "bookings" WHERE "id" = NEW."booking_id";
    target_path := CASE WHEN is_from_partner
      THEN '/bookings?messageBookingId=' || NEW."booking_id"::TEXT
      ELSE '/partner/bookings?messageBookingId=' || NEW."booking_id"::TEXT END;
  ELSIF NEW."statement_id" IS NOT NULL THEN
    SELECT "partner_company_id" INTO partner_id FROM "partner_statements" WHERE "id" = NEW."statement_id";
    target_path := CASE WHEN is_from_partner
      THEN '/statements?statementId=' || NEW."statement_id"::TEXT
      ELSE '/partner/statements?statementId=' || NEW."statement_id"::TEXT END;
  ELSE
    SELECT "partner_company_id" INTO partner_id FROM "disputes" WHERE "id" = NEW."dispute_id";
    target_path := CASE WHEN is_from_partner
      THEN '/disputes?id=' || NEW."dispute_id"::TEXT
      ELSE '/partner/disputes?id=' || NEW."dispute_id"::TEXT END;
  END IF;

  INSERT INTO "notifications" ("recipient_user_id", "category", "priority", "title", "body", "deep_link", "source_entity_type", "source_entity_id")
  SELECT u."id", 'MESSAGE', 'NORMAL', 'New shared message', 'A business record has a new shared message.',
    target_path, 'BUSINESS_MESSAGE', NEW."id"
  FROM "user" u LEFT JOIN "notification_preferences" p ON p."user_id" = u."id" AND p."category" = 'MESSAGE'
  WHERE (
    (is_from_partner AND u."role" = 'PLATFORM_ADMIN')
    OR
    (NOT is_from_partner AND u."role" IN ('PARTNER_ADMIN', 'PARTNER_OPERATOR') AND u."partner_company_id" = partner_id)
  )
  AND u."id" <> NEW."created_by_user_id"
  AND COALESCE(p."enabled", true)
  ON CONFLICT DO NOTHING;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
ALTER FUNCTION "notify_shared_message"() SET search_path FROM CURRENT;
