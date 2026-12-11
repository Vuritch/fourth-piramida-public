-- A committed per-recipient revision is a resumable invalidation cursor.
-- The inbox remains the durable source; no private notification body is broadcast.
CREATE TABLE "notification_feed_states" (
  "user_id" UUID PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  "revision" BIGINT NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "notification_feed_states" ("user_id", "revision")
SELECT DISTINCT "recipient_user_id", 1 FROM "notifications";

CREATE FUNCTION "advance_notification_feed"(recipient UUID) RETURNS VOID AS $$
BEGIN
  INSERT INTO "notification_feed_states" ("user_id", "revision")
  SELECT recipient, 1 WHERE EXISTS (SELECT 1 FROM "user" WHERE "id" = recipient)
  ON CONFLICT ("user_id") DO UPDATE SET "revision" = "notification_feed_states"."revision" + 1,
    "updated_at" = CURRENT_TIMESTAMP;
  PERFORM pg_notify('fourth_piramida_notifications', json_build_object(
    'schema', current_schema(), 'recipient', recipient)::text);
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;

CREATE FUNCTION "notification_feed_inserted"() RETURNS TRIGGER AS $$
DECLARE recipient UUID;
BEGIN
  FOR recipient IN SELECT DISTINCT "recipient_user_id" FROM new_notifications ORDER BY "recipient_user_id" LOOP
    PERFORM "advance_notification_feed"(recipient);
  END LOOP;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;
CREATE FUNCTION "notification_feed_updated"() RETURNS TRIGGER AS $$
DECLARE recipient UUID;
BEGIN
  FOR recipient IN SELECT "recipient_user_id" FROM new_notifications
    UNION SELECT "recipient_user_id" FROM old_notifications ORDER BY "recipient_user_id" LOOP
    PERFORM "advance_notification_feed"(recipient);
  END LOOP;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;
CREATE FUNCTION "notification_feed_deleted"() RETURNS TRIGGER AS $$
DECLARE recipient UUID;
BEGIN
  FOR recipient IN SELECT DISTINCT "recipient_user_id" FROM old_notifications ORDER BY "recipient_user_id" LOOP
    PERFORM "advance_notification_feed"(recipient);
  END LOOP;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;
CREATE TRIGGER "notification_feed_insert" AFTER INSERT ON "notifications"
REFERENCING NEW TABLE AS new_notifications FOR EACH STATEMENT EXECUTE FUNCTION "notification_feed_inserted"();
CREATE TRIGGER "notification_feed_update" AFTER UPDATE ON "notifications"
REFERENCING OLD TABLE AS old_notifications NEW TABLE AS new_notifications FOR EACH STATEMENT EXECUTE FUNCTION "notification_feed_updated"();
CREATE TRIGGER "notification_feed_delete" AFTER DELETE ON "notifications"
REFERENCING OLD TABLE AS old_notifications FOR EACH STATEMENT EXECUTE FUNCTION "notification_feed_deleted"();

CREATE FUNCTION "notification_preference_changed"() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "advance_notification_feed"(OLD."user_id"); RETURN OLD;
  END IF;
  PERFORM "advance_notification_feed"(NEW."user_id"); RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path FROM CURRENT;
CREATE TRIGGER "notification_preference_feed" AFTER INSERT OR UPDATE OR DELETE ON "notification_preferences"
FOR EACH ROW EXECUTE FUNCTION "notification_preference_changed"();
