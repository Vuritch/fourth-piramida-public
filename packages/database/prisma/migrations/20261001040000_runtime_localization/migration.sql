CREATE TABLE "platform_languages" (
  "code" VARCHAR(10) PRIMARY KEY,
  "name" VARCHAR(80) NOT NULL,
  "native_name" VARCHAR(80) NOT NULL,
  "direction" VARCHAR(3) NOT NULL DEFAULT 'LTR',
  "is_enabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "is_default" BOOLEAN NOT NULL DEFAULT FALSE,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_languages_code_check" CHECK ("code" ~ '^[A-Za-z0-9-]{2,10}$'),
  CONSTRAINT "platform_languages_direction_check" CHECK ("direction" IN ('LTR', 'RTL')),
  CONSTRAINT "platform_languages_default_enabled_check" CHECK (NOT "is_default" OR "is_enabled")
);

CREATE UNIQUE INDEX "platform_languages_one_default" ON "platform_languages" ("is_default") WHERE "is_default";

INSERT INTO "platform_languages" ("code", "name", "native_name", "direction", "is_enabled", "is_default") VALUES
  ('en', 'English', 'English', 'LTR', TRUE, TRUE),
  ('ar', 'Arabic', 'العربية', 'RTL', TRUE, FALSE),
  ('pl', 'Polish', 'Polski', 'LTR', TRUE, FALSE),
  ('de', 'German', 'Deutsch', 'LTR', TRUE, FALSE);

ALTER TABLE "user" ADD COLUMN "preferred_language_code" VARCHAR(10) NOT NULL DEFAULT 'en';
ALTER TABLE "user" ADD CONSTRAINT "user_preferred_language_code_fkey"
  FOREIGN KEY ("preferred_language_code") REFERENCES "platform_languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ui_translations" (
  "language_code" VARCHAR(10) NOT NULL REFERENCES "platform_languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE,
  "key" VARCHAR(80) NOT NULL,
  "value" TEXT NOT NULL,
  "updated_by_user_id" UUID NOT NULL REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("language_code", "key"),
  CONSTRAINT "ui_translations_value_not_blank" CHECK (length(btrim("value")) > 0)
);

CREATE TABLE "ui_translation_revisions" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "language_code" VARCHAR(10) NOT NULL REFERENCES "platform_languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE,
  "key" VARCHAR(80) NOT NULL,
  "previous_value" TEXT,
  "new_value" TEXT NOT NULL,
  "actor_id" UUID NOT NULL REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ui_translation_revisions_language_code_created_at_idx"
  ON "ui_translation_revisions"("language_code", "created_at");

CREATE FUNCTION prevent_ui_translation_revision_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'UI translation revisions are immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ui_translation_revisions_immutable
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "ui_translation_revisions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_ui_translation_revision_mutation();
