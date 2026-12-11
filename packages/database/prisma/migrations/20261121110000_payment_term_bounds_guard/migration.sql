-- Enforce non-null integer between 1 and 365 for offset modes, and NULL for scheduled modes
ALTER TABLE "partner_payment_term_versions"
  DROP CONSTRAINT IF EXISTS "partner_payment_term_versions_offset_check";

ALTER TABLE "partner_payment_term_versions"
  ADD CONSTRAINT "partner_payment_term_versions_offset_check" CHECK (
    ("mode" IN ('DAYS_AFTER_STATEMENT', 'DAYS_AFTER_COMPLETION') AND "offset_days" IS NOT NULL AND "offset_days" BETWEEN 1 AND 365) OR
    ("mode" IN ('WEEKLY', 'EVERY_14_DAYS', 'MONTHLY') AND "offset_days" IS NULL)
  ) NOT VALID;
