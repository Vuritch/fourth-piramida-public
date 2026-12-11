CREATE INDEX CONCURRENTLY IF NOT EXISTS "chat_messages_body_search_idx" ON "chat_messages" USING GIN ("body" gin_trgm_ops);
CREATE INDEX CONCURRENTLY IF NOT EXISTS "chat_attachments_file_name_search_idx" ON "chat_attachments" USING GIN ("file_name" gin_trgm_ops);
