BEGIN;
ALTER TABLE business_messages ADD COLUMN request_id UUID, ADD COLUMN request_hash VARCHAR(64);
CREATE UNIQUE INDEX business_messages_actor_request_key ON business_messages(created_by_user_id,request_id);
COMMIT;
