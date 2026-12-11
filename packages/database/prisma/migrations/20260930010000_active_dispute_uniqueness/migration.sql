CREATE UNIQUE INDEX "disputes_one_active_target" ON "disputes"("partner_company_id", "target_type", "target_id")
  WHERE "status" IN ('OPEN', 'UNDER_REVIEW', 'WAITING_FOR_PARTNER');
