-- Incremental upgrades start a new migration connection, so they cannot rely on
-- the extension search path set by earlier, already-applied search migrations.
SELECT set_config('search_path', quote_ident(current_schema()) || ', ' || quote_ident(n.nspname), false)
FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='pg_trgm';
CREATE INDEX CONCURRENTLY IF NOT EXISTS "chat_messages_body_search_idx" ON "chat_messages" USING GIN ("body" gin_trgm_ops);
CREATE INDEX CONCURRENTLY IF NOT EXISTS "chat_attachments_file_name_search_idx" ON "chat_attachments" USING GIN ("file_name" gin_trgm_ops);
