ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "hide_price_on_landing" BOOLEAN NOT NULL DEFAULT false;
