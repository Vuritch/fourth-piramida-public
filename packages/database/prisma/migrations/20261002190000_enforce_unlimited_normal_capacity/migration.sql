-- Enforce final capacity model: Normal Product policy is UNLIMITED by default
UPDATE "product_availability_policies"
SET "capacity_mode" = 'UNLIMITED',
    "default_capacity" = NULL;
