BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
CREATE TABLE booking_search_documents (
  booking_id uuid PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE ON UPDATE CASCADE,
  partner_text text NOT NULL,
  platform_text text NOT NULL
);
CREATE INDEX booking_search_partner_text_idx ON booking_search_documents USING gin(partner_text public.gin_trgm_ops);
CREATE INDEX booking_search_platform_text_idx ON booking_search_documents USING gin(platform_text public.gin_trgm_ops);

-- Store only booking-owned searchable text. Product/company/tag matches read
-- their small current tables, so renaming a company never rewrites its history.
-- Protected passenger identity fields are deliberately excluded from search.
CREATE FUNCTION rebuild_booking_search_documents(schema_name text, ids uuid[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format($query$
    INSERT INTO %1$I.booking_search_documents(booking_id,partner_text,platform_text)
    SELECT b.id, d.text,
      translate(lower(normalize(concat_ws(' ',d.text,b.pickup_internal_note),NFKC)),'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789')
    FROM %1$I.bookings b CROSS JOIN LATERAL (
      SELECT translate(lower(normalize(concat_ws(' ',
        b.id,b.official_reference,b.partner_reference,replace(b.official_reference,'-',''),
        b.lead_guest_name,b.lead_guest_phone,regexp_replace(coalesce(b.lead_guest_phone,''),'[^0-9]','','g'),b.lead_guest_email,
        b.pickup_hotel_name,b.room_number,b.departure_local_time,b.pickup_local_time,b.guest_language_code,
        concat(b.adult_count,' adults ',b.child_count,' children ',b.infant_count,' infants ',b.adult_count+b.child_count+b.infant_count,' pax'),
        (SELECT string_agg(concat_ws(' ',p->>'name',p->>'ageYears'),' ') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b.passengers)='array' THEN b.passengers ELSE '[]'::jsonb END) p),
        b.pickup_partner_note,b.notes,array_to_string(b.custom_tags,' '),b.promotion_code,
        b.approval_status,replace(b.approval_status::text,'_',' '),b.completion_status,replace(b.completion_status::text,'_',' '),
        b.exception_status,replace(b.exception_status::text,'_',' '),b.readiness_status,
        b.service_date,to_char(b.service_date,'DD-MM-YYYY'),to_char(b.service_date,'DD/MM/YYYY'),to_char(b.service_date,'DD.MM.YYYY')
      ),NFKC)),'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789') AS text
    ) d WHERE $1::uuid[] IS NULL OR b.id=ANY($1)
    ON CONFLICT(booking_id) DO UPDATE SET partner_text=EXCLUDED.partner_text,platform_text=EXCLUDED.platform_text
  $query$,schema_name) USING ids;
END $$;

CREATE FUNCTION booking_search_document_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND ROW(NEW.official_reference,NEW.partner_reference,NEW.lead_guest_name,NEW.lead_guest_phone,NEW.lead_guest_email,
    NEW.pickup_hotel_name,NEW.room_number,NEW.departure_local_time,NEW.pickup_local_time,NEW.guest_language_code,NEW.adult_count,NEW.child_count,
    NEW.infant_count,NEW.passengers,NEW.pickup_partner_note,NEW.notes,NEW.custom_tags,NEW.promotion_code,NEW.approval_status,NEW.completion_status,
    NEW.exception_status,NEW.readiness_status,NEW.service_date,NEW.pickup_internal_note)
    IS NOT DISTINCT FROM ROW(OLD.official_reference,OLD.partner_reference,OLD.lead_guest_name,OLD.lead_guest_phone,OLD.lead_guest_email,
    OLD.pickup_hotel_name,OLD.room_number,OLD.departure_local_time,OLD.pickup_local_time,OLD.guest_language_code,OLD.adult_count,OLD.child_count,
    OLD.infant_count,OLD.passengers,OLD.pickup_partner_note,OLD.notes,OLD.custom_tags,OLD.promotion_code,OLD.approval_status,OLD.completion_status,
    OLD.exception_status,OLD.readiness_status,OLD.service_date,OLD.pickup_internal_note) THEN RETURN NEW; END IF;
  EXECUTE format('SELECT %I.rebuild_booking_search_documents($1,$2)',TG_TABLE_SCHEMA) USING TG_TABLE_SCHEMA,ARRAY[NEW.id];
  RETURN NEW;
END $$;
CREATE TRIGGER booking_search_document_changed AFTER INSERT OR UPDATE OF official_reference,partner_reference,lead_guest_name,lead_guest_phone,lead_guest_email,
  pickup_hotel_name,room_number,departure_local_time,pickup_local_time,guest_language_code,adult_count,child_count,infant_count,passengers,
  pickup_partner_note,notes,custom_tags,promotion_code,approval_status,completion_status,exception_status,readiness_status,service_date,pickup_internal_note
  ON bookings FOR EACH ROW EXECUTE FUNCTION booking_search_document_changed();
SELECT rebuild_booking_search_documents(current_schema(),NULL);
COMMIT;
