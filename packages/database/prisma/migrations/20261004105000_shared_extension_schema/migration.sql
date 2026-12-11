-- Extensions are database-wide. Keep GiST operator classes outside disposable
-- schemas so dropping a test schema cannot remove another schema's constraints.
DO $$
DECLARE extension_schema TEXT;
BEGIN
  SELECT n.nspname INTO extension_schema FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='btree_gist';
  IF extension_schema IS NOT NULL AND extension_schema <> 'public' THEN
    ALTER EXTENSION btree_gist SET SCHEMA public;
  END IF;
END;
$$;
