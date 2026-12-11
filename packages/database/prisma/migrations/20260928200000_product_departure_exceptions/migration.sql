CREATE TYPE "product_departure_exception_state" AS ENUM ('OPEN', 'ON_REQUEST', 'CLOSED');
CREATE TABLE "product_departure_exceptions" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "service_date" DATE NOT NULL,
  "local_time" VARCHAR(5) NOT NULL,
  "state" "product_departure_exception_state" NOT NULL,
  "capacity_limit" INTEGER,
  "reason" VARCHAR(500),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_departure_exceptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_departure_exceptions_time_check" CHECK ("local_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  CONSTRAINT "product_departure_exceptions_capacity_check" CHECK ("capacity_limit" IS NULL OR "capacity_limit" > 0)
);
CREATE UNIQUE INDEX "product_departure_exceptions_product_date_time_key"
  ON "product_departure_exceptions"("product_id", "service_date", "local_time");
CREATE INDEX "product_departure_exceptions_product_date_idx"
  ON "product_departure_exceptions"("product_id", "service_date");
ALTER TABLE "product_departure_exceptions" ADD CONSTRAINT "product_departure_exceptions_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
