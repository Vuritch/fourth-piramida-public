-- A trigger executes with the runtime connection's search_path. Resolve its
-- table through TG_TABLE_SCHEMA so isolated schemas enforce the same rule.
CREATE OR REPLACE FUNCTION "assert_product_guest_range_nonoverlap"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  has_overlap BOOLEAN;
BEGIN
  IF NEW."kind" = 'GUEST_RANGE' AND NEW."is_active" THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW."product_id"::text, 0));

    EXECUTE format(
      'SELECT EXISTS (
        SELECT 1 FROM %I."product_price_components" AS existing
        WHERE existing."product_id" = $1
          AND existing."id" <> $2
          AND existing."kind" = ''GUEST_RANGE''
          AND existing."is_active"
          AND $3 <= existing."max_guests"
          AND $4 >= existing."min_guests"
      )',
      TG_TABLE_SCHEMA
    )
    INTO has_overlap
    USING NEW."product_id", NEW."id", NEW."min_guests", NEW."max_guests";

    IF has_overlap THEN
      RAISE EXCEPTION 'Guest range components cannot overlap.'
        USING ERRCODE = '23514',
              CONSTRAINT = 'product_price_components_nonoverlap';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
