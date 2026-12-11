-- Collection reversals must read the same schema as the row being inserted.
-- An unqualified lookup otherwise reads public rows/types from an isolated schema.
DO $$
DECLARE target_schema TEXT := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION %I.validate_booking_customer_collection() SET search_path = %I, pg_catalog',
    target_schema, target_schema);
END;
$$;
