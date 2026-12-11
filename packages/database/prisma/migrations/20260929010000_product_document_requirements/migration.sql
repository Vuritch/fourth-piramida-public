CREATE TYPE "product_document_scope" AS ENUM ('BOOKING', 'PASSENGER');
CREATE TYPE "product_document_visibility" AS ENUM ('PARTNER_AND_PLATFORM', 'PLATFORM_ONLY');

CREATE TABLE "product_document_requirements" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "code" VARCHAR(64) NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "scope" "product_document_scope" NOT NULL,
  "is_required" BOOLEAN NOT NULL DEFAULT false,
  "allow_multiple" BOOLEAN NOT NULL DEFAULT false,
  "allowed_mime_types" TEXT[] NOT NULL,
  "max_size_bytes" INTEGER NOT NULL,
  "visibility" "product_document_visibility" NOT NULL DEFAULT 'PARTNER_AND_PLATFORM',
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_document_requirements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_document_requirements_product_id_code_key" UNIQUE ("product_id", "code"),
  CONSTRAINT "product_document_requirements_max_size_bytes_check" CHECK ("max_size_bytes" > 0 AND "max_size_bytes" <= 20971520),
  CONSTRAINT "product_document_requirements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "product_document_requirements_product_id_is_active_sort_order_idx"
  ON "product_document_requirements"("product_id", "is_active", "sort_order");
