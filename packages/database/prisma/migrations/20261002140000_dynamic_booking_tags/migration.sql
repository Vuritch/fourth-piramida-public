ALTER TABLE "bookings" ADD COLUMN "tag_ids" UUID[] NOT NULL DEFAULT '{}', ADD COLUMN "custom_tags" TEXT[] NOT NULL DEFAULT '{}';
CREATE TABLE "booking_tags" (id UUID PRIMARY KEY DEFAULT uuidv7(), label VARCHAR(80) NOT NULL CHECK(length(trim(label))>0), is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT now());
CREATE UNIQUE INDEX "booking_tags_label_unique" ON "booking_tags"(lower(trim(label)));
CREATE TRIGGER "booking_tags_localization_changed" AFTER INSERT OR UPDATE OR DELETE ON "booking_tags" FOR EACH STATEMENT EXECUTE FUNCTION "bump_localization_revision"();
