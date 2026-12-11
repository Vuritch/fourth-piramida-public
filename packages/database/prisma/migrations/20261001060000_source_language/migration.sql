ALTER TABLE "platform_languages" ADD COLUMN "is_source" BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE "platform_languages" SET "is_source" = TRUE WHERE "code" = 'en';
CREATE UNIQUE INDEX "platform_languages_one_source" ON "platform_languages" ("is_source") WHERE "is_source";
