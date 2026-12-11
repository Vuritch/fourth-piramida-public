-- PostgreSQL resolves the table reference inside this default function at call time.
-- Pin each schema's copy to its own platform_languages table, including isolated test schemas.
DO $$
DECLARE
  language_schema text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION %I.current_default_language_code() SET search_path = %I, pg_catalog',
    language_schema, language_schema);
END;
$$;
