CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- An existing extension may live outside the application's schema. Resolve its
-- operator classes through that schema while keeping application tables first.
SELECT set_config('search_path', quote_ident(current_schema()) || ', ' || quote_ident(n.nspname), false)
FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm';

CREATE INDEX "bookings_reference_trgm_idx" ON "bookings" USING gin ("official_reference" gin_trgm_ops);
CREATE INDEX "bookings_guest_name_trgm_idx" ON "bookings" USING gin ("lead_guest_name" gin_trgm_ops);
CREATE INDEX "bookings_guest_phone_trgm_idx" ON "bookings" USING gin ("lead_guest_phone" gin_trgm_ops);
CREATE INDEX "bookings_partner_reference_trgm_idx" ON "bookings" USING gin ("partner_reference" gin_trgm_ops);
CREATE INDEX "products_name_trgm_idx" ON "products" USING gin ("name" gin_trgm_ops);
CREATE INDEX "hotels_name_trgm_idx" ON "hotels" USING gin ("name" gin_trgm_ops);
CREATE INDEX "partner_companies_names_trgm_idx" ON "partner_companies" USING gin ("legal_name" gin_trgm_ops, "display_name" gin_trgm_ops);
CREATE INDEX "disputes_subject_trgm_idx" ON "disputes" USING gin ("subject" gin_trgm_ops);
CREATE INDEX "booking_customer_collections_reference_trgm_idx" ON "booking_customer_collections" USING gin ("reference" gin_trgm_ops);
CREATE INDEX "partner_money_transfers_reference_trgm_idx" ON "partner_money_transfers" USING gin ("reference" gin_trgm_ops);
