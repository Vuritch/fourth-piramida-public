DO $$
DECLARE localization_schema text := current_schema(); table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['hotels', 'hotel_translations'] LOOP
    EXECUTE format('CREATE TRIGGER localization_revision_changed AFTER INSERT OR UPDATE OR DELETE ON %I.%I
      FOR EACH STATEMENT EXECUTE FUNCTION %I.bump_localization_revision()', localization_schema, table_name, localization_schema);
  END LOOP;
END;
$$;
