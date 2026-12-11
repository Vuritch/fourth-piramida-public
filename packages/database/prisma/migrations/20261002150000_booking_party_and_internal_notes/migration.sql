ALTER TABLE "products" ADD COLUMN "internal_notes" TEXT;
ALTER TABLE "bookings" ADD COLUMN "party_revision" INTEGER NOT NULL DEFAULT 0 CHECK (party_revision >= 0);
ALTER TABLE "booking_requirement_waivers" ADD COLUMN "party_revision" INTEGER NOT NULL DEFAULT 0 CHECK (party_revision >= 0);
DROP INDEX "booking_requirement_waivers_booking_id_requirement_key_key";
CREATE UNIQUE INDEX "booking_requirement_waivers_booking_id_requirement_key_party_rev" ON "booking_requirement_waivers" (booking_id, requirement_key, party_revision);
