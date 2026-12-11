CREATE TABLE "localization_revisions" ("id" INTEGER NOT NULL PRIMARY KEY CHECK ("id" = 1),
  "revision" BIGINT NOT NULL DEFAULT 0);
INSERT INTO "localization_revisions" ("id") VALUES (1);
CREATE FUNCTION "bump_localization_revision"() RETURNS TRIGGER AS $$
BEGIN
  UPDATE "localization_revisions" SET "revision" = "revision" + 1 WHERE "id" = 1;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
DO $$
DECLARE localization_schema text := current_schema(); table_name text;
BEGIN
  EXECUTE format('ALTER FUNCTION %I.bump_localization_revision() SET search_path = %I, pg_catalog', localization_schema, localization_schema);
  FOREACH table_name IN ARRAY ARRAY['platform_languages', 'ui_translations', 'product_option_groups',
    'product_option_choices', 'product_price_components', 'product_media', 'product_document_requirements',
    'product_pickup_mode_configs', 'payment_methods'] LOOP
    EXECUTE format('CREATE TRIGGER localization_revision_changed AFTER INSERT OR UPDATE OR DELETE ON %I.%I
      FOR EACH STATEMENT EXECUTE FUNCTION %I.bump_localization_revision()', localization_schema, table_name, localization_schema);
  END LOOP;
END;
$$;
