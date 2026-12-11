DO $$
DECLARE
  due_schema text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION %I.create_partner_due_state() SET search_path = %I, pg_catalog',
    due_schema, due_schema);
  EXECUTE format('ALTER FUNCTION %I.invalidate_partner_due_state() SET search_path = %I, pg_catalog',
    due_schema, due_schema);
END;
$$;
