ALTER TABLE "platform_languages"
  ADD COLUMN "require_business_content" BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE "platform_languages" SET "require_business_content" = TRUE
WHERE "code" IN ('en', 'ar', 'pl', 'de');
