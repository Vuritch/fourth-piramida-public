CREATE INDEX "bookings_submitted_at_id_idx"
  ON "bookings"("submitted_at" DESC, "id" DESC);

CREATE INDEX "bookings_partner_company_id_submitted_at_id_idx"
  ON "bookings"("partner_company_id", "submitted_at" DESC, "id" DESC);

CREATE INDEX "bookings_updated_at_id_idx"
  ON "bookings"("updated_at" DESC, "id" DESC);

CREATE INDEX "bookings_partner_company_id_updated_at_id_idx"
  ON "bookings"("partner_company_id", "updated_at" DESC, "id" DESC);
