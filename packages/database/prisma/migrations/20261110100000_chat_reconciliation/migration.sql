ALTER TABLE "chat_conversations" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "chat_messages" ADD COLUMN "mutation_revision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_message_mutation_revision_check" CHECK (mutation_revision >= 0);
CREATE INDEX "chat_messages_conversation_id_mutation_revision_idx" ON "chat_messages" ("conversation_id", "mutation_revision");
CREATE TABLE "chat_reactions" (
  "message_id" UUID NOT NULL REFERENCES "chat_messages"("id") ON DELETE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "user"("id") ON DELETE RESTRICT,
  "emoji" VARCHAR(16) NOT NULL CHECK (emoji IN ('👍','❤️','😂','😮','😢','🙏')),
  PRIMARY KEY ("message_id", "user_id")
);
