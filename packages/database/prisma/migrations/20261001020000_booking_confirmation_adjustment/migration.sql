ALTER TABLE "booking_commercial_snapshots"
  ADD COLUMN "adjustment_kind" VARCHAR(32),
  ADD COLUMN "adjustment_value" DECIMAL(14,2),
  ADD COLUMN "adjustment_usd_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN "adjustment_reason" VARCHAR(1000);

ALTER TABLE "booking_commercial_snapshots"
  ADD CONSTRAINT "booking_adjustment_snapshot_complete" CHECK (
    ("adjustment_kind" IS NULL AND "adjustment_value" IS NULL AND "adjustment_usd_amount" = 0 AND "adjustment_reason" IS NULL)
    OR
    ("adjustment_kind" IN ('PERCENT_DISCOUNT', 'FIXED_DISCOUNT', 'FIXED_SURCHARGE', 'FULL_OVERRIDE')
      AND "adjustment_value" IS NOT NULL AND "adjustment_reason" IS NOT NULL)
  );
