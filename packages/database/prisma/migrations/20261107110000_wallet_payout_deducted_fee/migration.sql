-- AlterTable
ALTER TABLE "wallet_payment_attempts" ADD COLUMN IF NOT EXISTS "fee_deducted" DECIMAL(14,2);
ALTER TABLE "wallet_payment_attempts" ADD COLUMN IF NOT EXISTS "fee_reason" VARCHAR(500);
