-- Operator classes may live in a shared extension schema rather than this application's schema.
SELECT set_config('search_path', quote_ident(current_schema()) || ', ' || quote_ident(n.nspname), false)
FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm';
CREATE INDEX "bookings_created_cursor_idx" ON "bookings" ("created_at" DESC, "id" DESC);
CREATE INDEX "bookings_partner_created_cursor_idx" ON "bookings" ("partner_company_id", "created_at" DESC, "id" DESC);
CREATE INDEX "guides_name_cursor_idx" ON "guides" ("name", "id");
CREATE INDEX "guides_status_name_cursor_idx" ON "guides" ("is_active", "name", "id");
CREATE INDEX "guides_search_trgm_idx" ON "guides" USING GIN ("name" gin_trgm_ops, "contact" gin_trgm_ops);
CREATE INDEX "guide_assignments_date_cursor_idx" ON "guide_assignments" ("service_date", "departure_local_time", "id");
CREATE INDEX "guide_assignments_guide_date_cursor_idx" ON "guide_assignments" ("guide_id", "service_date", "departure_local_time", "id");
CREATE INDEX "partner_groups_name_cursor_idx" ON "partner_groups" ("name", "id");
CREATE INDEX "partner_groups_search_trgm_idx" ON "partner_groups" USING GIN ("name" gin_trgm_ops, "description" gin_trgm_ops);
CREATE INDEX "partners_name_cursor_idx" ON "partner_companies" ("legal_name", "id");
CREATE INDEX "promotions_created_cursor_idx" ON "promotions" ("created_at" DESC, "id" DESC);
CREATE INDEX "promotions_search_trgm_idx" ON "promotions" USING GIN ("name" gin_trgm_ops, "code" gin_trgm_ops);
CREATE INDEX "booking_tags_label_cursor_idx" ON "booking_tags" ("label", "id");
CREATE INDEX "booking_tags_search_trgm_idx" ON "booking_tags" USING GIN ("label" gin_trgm_ops);
CREATE INDEX "users_partner_role_cursor_idx" ON "user" ("partner_company_id", "role", "id" DESC);
CREATE INDEX "invitations_partner_cursor_idx" ON "partner_invitations" ("partner_company_id", "id" DESC);
