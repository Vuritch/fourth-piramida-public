ALTER TABLE "finance_receipts" ADD COLUMN "expired_at" TIMESTAMPTZ(3);
ALTER TABLE "finance_receipts" ADD COLUMN "purged_at" TIMESTAMPTZ(3);
CREATE INDEX "finance_receipts_pending_cleanup_idx" ON "finance_receipts"("created_at")
  WHERE "claimed_at" IS NULL AND "expired_at" IS NULL;
CREATE INDEX "finance_receipts_expired_cleanup_idx" ON "finance_receipts"("expired_at")
  WHERE "purged_at" IS NULL;
CREATE OR REPLACE FUNCTION "protect_finance_receipts"() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND
    (to_jsonb(NEW) - 'claimed_at' - 'expired_at' - 'purged_at') =
      (to_jsonb(OLD) - 'claimed_at' - 'expired_at' - 'purged_at') THEN
    IF OLD."claimed_at" IS NULL AND OLD."expired_at" IS NULL AND OLD."purged_at" IS NULL AND
      NEW."claimed_at" IS NOT NULL AND NEW."expired_at" IS NULL AND NEW."purged_at" IS NULL THEN
      RETURN NEW;
    END IF;
    IF OLD."claimed_at" IS NULL AND OLD."expired_at" IS NULL AND OLD."purged_at" IS NULL AND
      NEW."claimed_at" IS NULL AND NEW."expired_at" IS NOT NULL AND NEW."purged_at" IS NULL THEN
      RETURN NEW;
    END IF;
    IF OLD."claimed_at" IS NULL AND OLD."expired_at" IS NOT NULL AND OLD."purged_at" IS NULL AND
      NEW."claimed_at" IS NULL AND NEW."expired_at" = OLD."expired_at" AND NEW."purged_at" IS NOT NULL THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'Finance receipt evidence is immutable.';
END;
$$ LANGUAGE plpgsql;
