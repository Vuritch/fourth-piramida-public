ALTER TABLE "platform_languages" DROP CONSTRAINT "platform_languages_code_check";
ALTER TABLE "platform_languages" ALTER COLUMN "code" TYPE VARCHAR(64);
ALTER TABLE "platform_languages" ADD CONSTRAINT "platform_languages_code_check"
  CHECK ("code" ~ '^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$');

ALTER TABLE "user" ALTER COLUMN "preferred_language_code" TYPE VARCHAR(64);
ALTER TABLE "ui_translations" ALTER COLUMN "language_code" TYPE VARCHAR(64);
ALTER TABLE "ui_translation_revisions" ALTER COLUMN "language_code" TYPE VARCHAR(64);
ALTER TABLE "ui_translations" ADD COLUMN "reviewed_source" BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE "product_translations" DROP CONSTRAINT "product_translations_locale_check";
ALTER TABLE "product_category_translations" DROP CONSTRAINT "product_category_translations_locale_check";
ALTER TABLE "product_translations" ALTER COLUMN "locale" TYPE VARCHAR(64);
ALTER TABLE "product_category_translations" ALTER COLUMN "locale" TYPE VARCHAR(64);
ALTER TABLE "product_translations" ADD CONSTRAINT "product_translations_locale_check"
  CHECK ("locale" ~ '^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$');
ALTER TABLE "product_category_translations" ADD CONSTRAINT "product_category_translations_locale_check"
  CHECK ("locale" ~ '^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$');
