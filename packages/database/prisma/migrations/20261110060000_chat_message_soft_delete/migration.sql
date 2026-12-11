ALTER TABLE "chat_messages" ADD COLUMN "deleted_at" TIMESTAMPTZ(3);
CREATE INDEX "chat_messages_deleted_at_idx" ON "chat_messages" ("deleted_at");
