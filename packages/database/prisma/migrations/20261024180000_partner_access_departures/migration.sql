-- AlterTable
ALTER TABLE "product_access_schedules" ADD COLUMN IF NOT EXISTS "departures" TEXT[] NOT NULL DEFAULT '{}';
