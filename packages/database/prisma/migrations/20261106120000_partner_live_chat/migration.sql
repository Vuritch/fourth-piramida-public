CREATE TABLE chat_conversations (
 id UUID PRIMARY KEY DEFAULT uuidv7(), partner_company_id UUID NOT NULL UNIQUE REFERENCES partner_companies(id) ON DELETE RESTRICT,
 sequence INTEGER NOT NULL DEFAULT 0 CHECK (sequence >= 0), updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX chat_conversations_updated_at_id_idx ON chat_conversations(updated_at DESC, id DESC);
CREATE TABLE chat_messages (
 id UUID PRIMARY KEY DEFAULT uuidv7(), conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE RESTRICT,
 sequence INTEGER NOT NULL CHECK (sequence > 0), sender_id UUID NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
 sender_side VARCHAR(10) NOT NULL CHECK (sender_side IN ('PLATFORM','PARTNER')), request_id UUID NOT NULL, request_hash VARCHAR(64) NOT NULL,
 body VARCHAR(5000) NOT NULL, created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(conversation_id, sequence), UNIQUE(conversation_id, sender_id, request_id)
);
CREATE TABLE chat_attachments (
 id UUID PRIMARY KEY DEFAULT uuidv7(), message_id UUID NOT NULL UNIQUE REFERENCES chat_messages(id) ON DELETE RESTRICT,
 file_name VARCHAR(255) NOT NULL, mime_type VARCHAR(60) NOT NULL, byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 5242880), storage_key VARCHAR(100) NOT NULL UNIQUE
);
CREATE TABLE chat_read_states (
 conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE, user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 sequence INTEGER NOT NULL DEFAULT 0 CHECK (sequence >= 0), side VARCHAR(10) NOT NULL CHECK(side IN ('PLATFORM','PARTNER')), PRIMARY KEY(conversation_id, user_id)
);
CREATE TABLE chat_presence (
 user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE, tab_id UUID NOT NULL, expires_at TIMESTAMPTZ(3) NOT NULL,
 conversation_id UUID REFERENCES chat_conversations(id) ON DELETE CASCADE, typing_until TIMESTAMPTZ(3), PRIMARY KEY(user_id, tab_id)
);
CREATE INDEX chat_presence_expires_at_idx ON chat_presence(expires_at);
