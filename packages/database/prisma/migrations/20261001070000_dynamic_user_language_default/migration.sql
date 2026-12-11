CREATE FUNCTION current_default_language_code() RETURNS VARCHAR(10)
LANGUAGE sql STABLE AS $$
  SELECT "code" FROM "platform_languages" WHERE "is_default" LIMIT 1
$$;

ALTER TABLE "user" ALTER COLUMN "preferred_language_code"
  SET DEFAULT current_default_language_code();
