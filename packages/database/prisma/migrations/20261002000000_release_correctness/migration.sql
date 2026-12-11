-- Preserve legacy rows and reversals; new recording requests carry stable IDs.
ALTER TABLE "partner_money_transfers"
  ADD COLUMN "request_id" UUID,
  ADD COLUMN "request_hash" VARCHAR(64),
  ADD CONSTRAINT "partner_money_transfers_request_pair_check" CHECK (
    ("request_id" IS NULL AND "request_hash" IS NULL) OR
    ("request_id" IS NOT NULL AND "request_hash" IS NOT NULL AND "request_hash" ~ '^[0-9a-f]{64}$'));
CREATE UNIQUE INDEX "partner_money_transfers_partner_request_key"
  ON "partner_money_transfers"("partner_company_id", "request_id");

ALTER TABLE "booking_customer_collections"
  ADD COLUMN "request_id" UUID,
  ADD COLUMN "request_hash" VARCHAR(64),
  ADD CONSTRAINT "booking_customer_collections_request_pair_check" CHECK (
    ("request_id" IS NULL AND "request_hash" IS NULL) OR
    ("request_id" IS NOT NULL AND "request_hash" IS NOT NULL AND "request_hash" ~ '^[0-9a-f]{64}$'));
CREATE UNIQUE INDEX "booking_customer_collections_booking_request_key"
  ON "booking_customer_collections"("booking_id", "request_id");

ALTER TABLE "hotel_translations" ALTER COLUMN "locale" TYPE VARCHAR(10);
ALTER TABLE "product_translations" DROP CONSTRAINT "product_translations_locale_check";
ALTER TABLE "product_category_translations" DROP CONSTRAINT "product_category_translations_locale_check";
ALTER TABLE "product_translations" ADD CONSTRAINT "product_translations_locale_check"
  CHECK ("locale" ~ '^[A-Za-z]{2,3}(-[A-Za-z]{4})?(-([A-Za-z]{2}|[0-9]{3}))?$');
ALTER TABLE "product_category_translations" ADD CONSTRAINT "product_category_translations_locale_check"
  CHECK ("locale" ~ '^[A-Za-z]{2,3}(-[A-Za-z]{4})?(-([A-Za-z]{2}|[0-9]{3}))?$');
ALTER TABLE "hotel_translations" ADD CONSTRAINT "hotel_translations_locale_check"
  CHECK ("locale" ~ '^[A-Za-z]{2,3}(-[A-Za-z]{4})?(-([A-Za-z]{2}|[0-9]{3}))?$');
