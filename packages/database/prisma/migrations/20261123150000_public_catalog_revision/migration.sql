-- The existing catalog revision covers public content, languages and product
-- visibility. Price changes use the same revision to preserve write lock order.
DO $$
DECLARE catalog_schema text := current_schema(); table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['product_base_prices', 'product_component_base_prices', 'product_option_base_prices'] LOOP
    EXECUTE format('CREATE TRIGGER localization_revision_changed AFTER INSERT OR UPDATE OR DELETE ON %I.%I
      FOR EACH STATEMENT EXECUTE FUNCTION %I.bump_localization_revision()', catalog_schema, table_name, catalog_schema);
  END LOOP;
END;
$$;
