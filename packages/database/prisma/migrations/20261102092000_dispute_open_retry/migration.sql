BEGIN;
ALTER TABLE disputes ADD COLUMN request_id UUID, ADD COLUMN request_hash VARCHAR(64);
CREATE UNIQUE INDEX disputes_actor_request_key ON disputes(opened_by_user_id,request_id);
COMMIT;
