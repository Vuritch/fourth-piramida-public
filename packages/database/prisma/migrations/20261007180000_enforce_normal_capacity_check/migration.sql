-- Replace product_availability_policies_values_check to enforce capacity_mode = 'UNLIMITED' AND default_capacity IS NULL
ALTER TABLE "product_availability_policies"
  DROP CONSTRAINT IF EXISTS "product_availability_policies_values_check";

ALTER TABLE "product_availability_policies"
  ADD CONSTRAINT "product_availability_policies_values_check" CHECK (
    "local_start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    AND length(trim("time_zone")) > 0
    AND "min_lead_minutes" >= 0
    AND ("max_advance_days" IS NULL OR "max_advance_days" >= 1)
    AND "few_left_threshold" >= 1
    AND "capacity_mode" = 'UNLIMITED'
    AND "default_capacity" IS NULL
  );
