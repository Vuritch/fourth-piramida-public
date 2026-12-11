ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "pickup_needs_reconfirmation" BOOLEAN NOT NULL DEFAULT false;
