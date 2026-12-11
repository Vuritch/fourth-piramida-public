-- Serialize overlapping guest-range writes per product. The API checks this
-- first for a useful validation error; the trigger closes the concurrent race.
CREATE FUNCTION "assert_product_guest_range_nonoverlap"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."kind" = 'GUEST_RANGE' AND NEW."is_active" THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW."product_id"::text, 0));

    IF EXISTS (
      SELECT 1
      FROM "product_price_components" AS existing
      WHERE existing."product_id" = NEW."product_id"
        AND existing."id" <> NEW."id"
        AND existing."kind" = 'GUEST_RANGE'
        AND existing."is_active"
        AND NEW."min_guests" <= existing."max_guests"
        AND NEW."max_guests" >= existing."min_guests"
    ) THEN
      RAISE EXCEPTION 'Guest range components cannot overlap.'
        USING ERRCODE = '23514',
              CONSTRAINT = 'product_price_components_nonoverlap';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "product_price_components_nonoverlap_trigger"
BEFORE INSERT OR UPDATE OF "product_id", "kind", "min_guests", "max_guests", "is_active"
ON "product_price_components"
FOR EACH ROW
EXECUTE FUNCTION "assert_product_guest_range_nonoverlap"();
