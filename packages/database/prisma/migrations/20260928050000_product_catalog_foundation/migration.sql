-- Phase 06A1: Core Product Catalog foundation.
--
-- The category table remains configurable by Platform Admin.
-- Booking units and lifecycle states are controlled domain enums.
-- No commercial pricing, schedules, capacity, pickup, or booking snapshots
-- are introduced in this migration.

CREATE TYPE "product_booking_unit" AS ENUM (
    'PER_PERSON',
    'PER_VEHICLE',
    'PER_GROUP',
    'MIXED'
);

CREATE TYPE "product_status" AS ENUM (
    'DRAFT',
    'READY_FOR_REVIEW',
    'PUBLISHED',
    'UNPUBLISHED',
    'ARCHIVED'
);

CREATE TABLE "product_categories" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_categories_sort_order_check"
        CHECK ("sort_order" >= 0),
    CONSTRAINT "product_categories_code_check"
        CHECK ("code" ~ '^[A-Z][A-Z0-9_]{1,49}$')
);

CREATE UNIQUE INDEX "product_categories_code_key"
    ON "product_categories"("code");

CREATE INDEX "product_categories_is_active_sort_order_idx"
    ON "product_categories"("is_active", "sort_order");

CREATE TABLE "products" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "category_id" UUID NOT NULL,
    "service_location" VARCHAR(160) NOT NULL,
    "booking_unit" "product_booking_unit" NOT NULL,
    "status" "product_status" NOT NULL DEFAULT 'DRAFT',
    "booking_cutoff_minutes" INTEGER,
    "published_at" TIMESTAMPTZ(3),
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "products_code_check"
        CHECK ("code" ~ '^[A-Z][A-Z0-9_-]{1,63}$'),
    CONSTRAINT "products_booking_cutoff_minutes_check"
        CHECK (
            "booking_cutoff_minutes" IS NULL
            OR "booking_cutoff_minutes" >= 0
        ),
    CONSTRAINT "products_archived_state_check"
        CHECK (
            (
                "status" = 'ARCHIVED'
                AND "archived_at" IS NOT NULL
            )
            OR (
                "status" <> 'ARCHIVED'
                AND "archived_at" IS NULL
            )
        )
);

CREATE UNIQUE INDEX "products_code_key"
    ON "products"("code");

CREATE INDEX "products_category_id_status_idx"
    ON "products"("category_id", "status");

CREATE INDEX "products_status_created_at_idx"
    ON "products"("status", "created_at");

ALTER TABLE "products"
    ADD CONSTRAINT "products_category_id_fkey"
    FOREIGN KEY ("category_id")
    REFERENCES "product_categories"("id")
    ON DELETE RESTRICT
    ON UPDATE CASCADE;
