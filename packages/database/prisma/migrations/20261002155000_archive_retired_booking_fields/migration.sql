-- Preserve retired operational/catalog data in the existing immutable audit log.
-- Ordered before the cleanup migration for new installations; safe when cleanup already ran.
DO $$
DECLARE retired_table TEXT;
BEGIN
  FOREACH retired_table IN ARRAY ARRAY['hotels', 'hotel_translations', 'hotel_suggestions', 'product_pickup_mode_configs'] LOOP
    IF to_regclass(format('%I.%I', current_schema(), retired_table)) IS NOT NULL THEN
      EXECUTE format('INSERT INTO administrative_audit_events(category, entity_type, entity_id, action, detail)
        SELECT ''CATALOG'', %L, coalesce(to_jsonb(t)->>''id'', to_jsonb(t)->>''hotel_id'', to_jsonb(t)->>''product_id'')::uuid,
          ''RETIRED_RECORD_ARCHIVED'', to_jsonb(t)::text FROM %I t', retired_table, retired_table);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='bookings' AND column_name='hotel_id') THEN
    INSERT INTO administrative_audit_events(category, entity_type, entity_id, partner_company_id, action, detail)
      SELECT 'BOOKING', 'BOOKING', id, partner_company_id, 'RETIRED_PICKUP_FIELDS_ARCHIVED',
        jsonb_build_object('hotelId', hotel_id, 'hotelSuggestionId', hotel_suggestion_id, 'pickupMode', pickup_mode,
          'customPickupLocation', custom_pickup_location, 'pickupMeetingPoint', pickup_meeting_point, 'pickupNotes', pickup_notes)::text
      FROM bookings WHERE hotel_id IS NOT NULL OR hotel_suggestion_id IS NOT NULL OR custom_pickup_location IS NOT NULL OR pickup_meeting_point IS NOT NULL OR pickup_notes IS NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='product_translations' AND column_name='full_description') THEN
    INSERT INTO administrative_audit_events(category, entity_type, entity_id, action, detail)
      SELECT 'CATALOG', 'PRODUCT_TRANSLATION', id, 'RETIRED_PRODUCT_CONTENT_ARCHIVED',
        jsonb_build_object('productId', product_id, 'locale', locale, 'fullDescription', full_description, 'whatToBring', what_to_bring, 'importantInformation', important_information)::text
      FROM product_translations;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='products' AND column_name='internal_notes') THEN
    INSERT INTO administrative_audit_events(category, entity_type, entity_id, action, detail)
      SELECT 'CATALOG', 'PRODUCT', id, 'RETIRED_PRODUCT_NOTES_ARCHIVED', jsonb_build_object('internalNotes', internal_notes)::text
      FROM products WHERE internal_notes IS NOT NULL;
  END IF;
END $$;
