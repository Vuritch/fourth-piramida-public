BEGIN;

-- Retiring the review stage must never publish an unfinished tour.
LOCK TABLE "products" IN ACCESS EXCLUSIVE MODE;
UPDATE "products"
SET "status" = 'DRAFT', "updated_at" = CURRENT_TIMESTAMP
WHERE "status" = 'READY_FOR_REVIEW';

ALTER TABLE "products" DROP CONSTRAINT "products_archived_state_check";
ALTER TABLE "products" ALTER COLUMN "status" DROP DEFAULT;
ALTER TYPE "product_status" RENAME TO "product_status_with_review";
CREATE TYPE "product_status" AS ENUM ('DRAFT', 'PUBLISHED', 'UNPUBLISHED', 'ARCHIVED');
ALTER TABLE "products" ALTER COLUMN "status" TYPE "product_status"
  USING ("status"::text::"product_status");
ALTER TABLE "products" ALTER COLUMN "status" SET DEFAULT 'DRAFT';
ALTER TABLE "products" ADD CONSTRAINT "products_archived_state_check" CHECK (
  ("status" = 'ARCHIVED' AND "archived_at" IS NOT NULL)
  OR ("status" <> 'ARCHIVED' AND "archived_at" IS NULL)
);
DROP TYPE "product_status_with_review";

COMMIT;
