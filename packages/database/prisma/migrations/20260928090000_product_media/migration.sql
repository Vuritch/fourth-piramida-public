CREATE TYPE "product_media_role" AS ENUM ('COVER', 'GALLERY');

CREATE TABLE "product_media" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "role" "product_media_role" NOT NULL,
  "source_url" VARCHAR(2048) NOT NULL,
  "mime_type" VARCHAR(100) NOT NULL,
  "alt_text" VARCHAR(250) NOT NULL,
  "width" INTEGER,
  "height" INTEGER,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_media_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_media_width_check" CHECK ("width" IS NULL OR "width" > 0),
  CONSTRAINT "product_media_height_check" CHECK ("height" IS NULL OR "height" > 0),
  CONSTRAINT "product_media_sort_order_check" CHECK ("sort_order" >= 0)
);

CREATE UNIQUE INDEX "product_media_one_cover_per_product"
  ON "product_media"("product_id") WHERE "role" = 'COVER';

CREATE INDEX "product_media_product_id_role_sort_order_idx"
  ON "product_media"("product_id", "role", "sort_order");

ALTER TABLE "product_media"
  ADD CONSTRAINT "product_media_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
